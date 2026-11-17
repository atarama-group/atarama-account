#!/usr/bin/env bash
# QA E2E — Sesiones activas e Historial de actividad (Atarama Account)
# Fase A: API con TRES sesiones simultáneas (jars A/B/C) — revocación remota,
#         cierre por cambio de contraseña, historial y rate de la propia sesión.
# Fase B: navegador — tarjetas con grids visibles y "Sesiones" fuera del menú.
set -u
cd /home/z/my-project
BASE=http://localhost:3000
QA=/tmp/qa
mkdir -p "$QA"
PASS=0; FAIL=0
ok() { echo "✅ PASS: $1"; PASS=$((PASS+1)); }
bad() { echo "❌ FAIL: $1"; FAIL=$((FAIL+1)); }

PWD1='Qa!Sesiones2026'
PWD2='Nueva!Sesion99'

JAR=/tmp/qa-jar
jq_get() { echo "$1" | bun -e 'const d=await new Response(Bun.stdin.stream()).json(); const v=eval("d." + process.argv.at(-1)); console.log(v === undefined ? "" : String(v))' "$2" 2>/dev/null; }

# Login por navegador con reintentos (la pestaña headless a veces queda
# wedged o el Enter cae antes de tiempo): 3 intentos con navegación fresca.
# Definida AQUÍ porque esta suite es autosuficiente y no importa qa-env.sh.
ui_login() {
  local U="$1" P="$2" i
  agent-browser cookies clear >/dev/null 2>&1
  for i in 1 2 3; do
    agent-browser close >/dev/null 2>&1   # reinicia el demonio: open solo no recupera pestañas wedged
    agent-browser open "$BASE" >/dev/null 2>&1
    agent-browser find role button click --name "Aceptar" >/dev/null 2>&1 || true   # el banner de cookies reaparece tras cookies clear: hay que aceptarlo ANTES de Entrar
    agent-browser find role button click --name "Entrar" >/dev/null 2>&1
    agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1   # el modal debe estar abierto E HIDRATADO antes de llenar (en dev, React tarda)
    agent-browser find label "Username" fill "$U" >/dev/null 2>&1
    agent-browser find label "Contraseña" fill "$P" >/dev/null 2>&1
    agent-browser press Enter >/dev/null 2>&1
    agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

cleanup_user() {
  bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
try {
  await c.connect();
  const u = await c.query(`DELETE FROM "User" WHERE username = $1 RETURNING id`, ["qa_ses"]);
  if (u.rows[0]) {
    await c.query(`DELETE FROM "Session" WHERE "userId" = $1`, [u.rows[0].id]);
    await c.query(`DELETE FROM "ActivityLog" WHERE "userId" = $1`, [u.rows[0].id]);
    console.log("qa_ses eliminado (con sesiones y actividad)");
  } else console.log("qa_ses no existia");
} catch (e) { console.log("limpieza falló:", e.message); }
finally { await c.end(); }' 2>/dev/null | tail -1
}
cleanup_user

# ── Arrancar servidor ────────────────────────────────────────────────────────
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null; rm -rf .next; sleep 2
setsid bash -c 'exec bun run dev > /dev/null 2>&1' &
for i in $(seq 1 60); do
  curl -s --max-time 2 "$BASE/api" 2>/dev/null | rg -q '"ok":true' && break; sleep 1
done
curl -s "$BASE/api" | rg -q '"schema":"ok"' && ok "servidor arriba + schema ok" || { bad "servidor"; exit 1; }

# ── Registro y primera sesión (jar A) ────────────────────────────────────────
curl -s -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"username\":\"qa_ses\",\"password\":\"$PWD1\",\"acepta_terminos\":true}" >/dev/null
ok "registro qa_ses"

C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 9.9.9.9' -d "{\"username\":\"qa_ses\",\"password\":\"Mala!Clave1\",\"acepta_terminos\":true}")
[ "$C" = 401 ] && ok "login fallido → 401 (y quedará en el historial)" || bad "login fallido: $C"

rm -f "$JAR"-a "$JAR"-b "$JAR"-c "$JAR"-d "$JAR"-e
curl -s -c "$JAR"-a -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 9.9.9.9' -d "{\"username\":\"qa_ses\",\"password\":\"$PWD1\",\"acepta_terminos\":true}" >/dev/null
S=$(curl -s -b "$JAR"-a "$BASE/api/auth/sessions")
N=$(jq_get "$S" "sessions.length")
CUR=$(jq_get "$S" "current")
# El registro auto-crea su sesión (auto-login) + la del login de A = 2
[ "$N" = 2 ] && ok "A: 2 sesiones (registro + login)" || bad "A: esperaba 2, hay $N"

# ── Segunda sesión (jar B) y revocación remota ──────────────────────────────
curl -s -c "$JAR"-b -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 8.8.8.8' -d "{\"username\":\"qa_ses\",\"password\":\"$PWD1\",\"acepta_terminos\":true}" >/dev/null
S=$(curl -s -b "$JAR"-a "$BASE/api/auth/sessions")
N=$(jq_get "$S" "sessions.length")
[ "$N" = 3 ] && ok "A: ve 3 sesiones activas" || bad "A: esperaba 3, hay $N"
B_ID=$(jq_get "$S" "sessions.find(s => !s.current).id")
[ -n "$B_ID" ] && ok "B_ID localizado ($B_ID)" || bad "B_ID no encontrado"

C=$(curl -s -b "$JAR"-a -o /dev/null -w '%{http_code}' -X DELETE "$BASE/api/auth/sessions" \
  -H 'Content-Type: application/json' -d "{\"sessionId\":\"$B_ID\"}")
[ "$C" = 200 ] && ok "A revoca la sesión de B → 200" || bad "revocación: $C"

C=$(curl -s -b "$JAR"-b -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 401 ] && ok "B: sesión revocada → /me 401" || bad "B sigue vivo: $C"
N=$(jq_get "$(curl -s -b "$JAR"-a "$BASE/api/auth/sessions")" "sessions.length")
[ "$N" = 2 ] && ok "A: lista vuelve a 2 sesiones" || bad "lista: $N"

# ── Cambio de contraseña cierra las demás sesiones ───────────────────────────
curl -s -c "$JAR"-c -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 7.7.7.7' -d "{\"username\":\"qa_ses\",\"password\":\"$PWD1\",\"acepta_terminos\":true}" >/dev/null
C=$(curl -s -b "$JAR"-a -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/change-password" \
  -H 'Content-Type: application/json' -d "{\"currentPassword\":\"$PWD1\",\"newPassword\":\"$PWD2\"}")
[ "$C" = 200 ] && ok "cambio de contraseña → 200" || bad "change-password: $C"

C=$(curl -s -b "$JAR"-c -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 401 ] && ok "C: expulsado por el cambio de contraseña → 401" || bad "C sigue vivo: $C"
C=$(curl -s -b "$JAR"-a -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 200 ] && ok "A: la sesión actual sobrevive al cambio → 200" || bad "A muerto: $C"

# ── Historial de actividad ───────────────────────────────────────────────────
ACT=$(curl -s -b "$JAR"-a "$BASE/api/auth/activity")
for T in register login_failed login session_revoked password_changed; do
  echo "$ACT" | rg -q "\"type\":\"$T\"" && ok "historial registra '$T'" || bad "historial sin '$T'"
done

# ── Cerrar las demás (all:true) y logout registrado ──────────────────────────
curl -s -c "$JAR"-d -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"qa_ses\",\"password\":\"$PWD2\",\"acepta_terminos\":true}" >/dev/null
R=$(curl -s -b "$JAR"-a -X DELETE "$BASE/api/auth/sessions" -H 'Content-Type: application/json' -d '{"all":true}')
echo "$R" | rg -q '"closed":1' && ok "all:true cierra la sesión D (1 cerrada)" || bad "all:true: $R"
C=$(curl -s -b "$JAR"-d -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 401 ] && ok "D: expulsada tras all:true" || bad "D sigue viva: $C"

curl -s -b "$JAR"-a -X POST "$BASE/api/auth/logout" >/dev/null
curl -s -c "$JAR"-e -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"qa_ses\",\"password\":\"$PWD2\",\"acepta_terminos\":true}" >/dev/null
ACT=$(curl -s -b "$JAR"-e "$BASE/api/auth/activity")
echo "$ACT" | rg -q '"type":"logout"' && ok "historial registra 'logout'" || bad "historial sin logout"

# ── Cerrar la propia sesión desde la lista ───────────────────────────────────
OWN=$(jq_get "$(curl -s -b "$JAR"-e "$BASE/api/auth/sessions")" "sessions.find(s => s.current).id")
R=$(curl -s -b "$JAR"-e -X DELETE "$BASE/api/auth/sessions" -H 'Content-Type: application/json' -d "{\"sessionId\":\"$OWN\"}")
echo "$R" | rg -q '"currentClosed":true' && ok "cerrar la propia sesión avisa currentClosed" || bad "self-revoke: $R"
C=$(curl -s -b "$JAR"-e -o /dev/null -w '%{http_code}' "$BASE/api/auth/sessions")
[ "$C" = 401 ] && ok "E: tras cerrarse a sí misma → 401" || bad "E viva: $C"

C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"qa_ses\",\"password\":\"$PWD1\",\"acepta_terminos\":true}")
[ "$C" = 401 ] && ok "contraseña VIEJA rechazada → 401" || bad "vieja: $C"

# ── FASE B: navegador ────────────────────────────────────────────────────────
# Pausa ANTES del login de navegador: el bucket 'login' es 10/min POR IP y la
# FASE A ya consumió ~8 (auditoría v6.5: sin pausa, el 429 silencioso del
# límite por IP dejaba el ui_login en "no entró" de forma intermitente).
sleep 25
ui_login "qa_ses" "$PWD2" && ok "UI: login con la contraseña final" || bad "UI: no entró"

agent-browser open "$BASE/panel/user/seguridad" >/dev/null 2>&1
agent-browser wait --text "Sesiones activas" --timeout 30000 >/dev/null 2>&1
agent-browser get count "[title='Próximamente']" | rg -q '^1$' \
  && ok "UI: menú sin 'Sesiones' (solo 1 pendiente)" || bad "UI: el menú aún lista Sesiones"
# El botón de sesiones vive AL COSTADO del de contraseña; el listado va en modal.
TILE="[...document.querySelectorAll('button')].find(b => b.textContent.includes('Sesiones activas'))"
agent-browser wait --fn "$TILE !== undefined" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: botón de sesiones al costado de contraseña" || bad "UI: falta el botón de sesiones"
agent-browser wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Cambiar contraseña'))" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: botón de cambiar contraseña al costado" || bad "UI: falta el botón de contraseña"
agent-browser eval "$TILE?.click()" >/dev/null 2>&1
agent-browser wait --fn "document.body.innerText.includes('ESTA SESIÓN')" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: modal lista la sesión actual con badge" || bad "UI: el modal no muestra la sesión actual"
agent-browser wait --text "Inicio de sesión" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: historial muestra eventos" || bad "UI: historial vacío"
agent-browser screenshot "$QA/10-seguridad-sesiones.png" >/dev/null 2>&1

# Cerrar UNA sesión ajena desde la UI (dentro del modal): toast + la ficha desaparece.
# Creamos antes una segunda sesión por API para que el modal tenga un botón 'Cerrar'.
rm -f "$JAR"-f
curl -s -c "$JAR"-f -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"qa_ses\",\"password\":\"$PWD2\",\"acepta_terminos\":true}" >/dev/null
agent-browser reload >/dev/null 2>&1 # el modal se cerró con la recarga: reabrir
agent-browser wait --fn "$TILE !== undefined" --timeout 30000 >/dev/null 2>&1
agent-browser eval "$TILE?.click()" >/dev/null 2>&1
agent-browser wait --fn "document.body.innerText.includes('ESTA SESIÓN')" --timeout 30000 >/dev/null 2>&1 # lista cargada
# Espera determinista del botón del tile (evita el 'Cerrar las demás' del modal) y click exacto
agent-browser wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Cerrar')" --timeout 10000 >/dev/null 2>&1 || true
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Cerrar')?.click()" >/dev/null 2>&1
agent-browser wait --text "Ese dispositivo tendrá que volver a entrar." --timeout 8000 >/dev/null 2>&1 \
  && ok "UI: cerrar sesión ajena muestra toast" || bad "UI: sin toast de cierre"
C=$(curl -s -b "$JAR"-f -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 401 ] && ok "UI: la sesión ajena cerrada ya no vale (401)" || bad "la sesión ajena sigue viva: $C"
agent-browser eval "document.body.innerText.includes('ESTA SESIÓN')" | rg -qi true \
  && ok "UI: tras el cierre queda la ficha propia" || bad "UI: la ficha propia desapareció"

# ── Limpieza ─────────────────────────────────────────────────────────────────
cleanup_user
agent-browser close >/dev/null 2>&1
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null

# ── Restaurar el build de producción ─────────────────────────────────────────
# Este test borra .next a propósito (corre en modo dev). Sin restaurarlo, TODA
# suite que corra después falla con «server no arranca» (batería qa-all.sh,
# suites encadenadas): se reconstruye antes de salir.
bun run build > /dev/null 2>&1
for i in $(seq 1 180); do [ -f .next/standalone/server.js ] && break; sleep 2; done

echo ""
echo "════════ RESULTADO: $PASS PASS / $FAIL FAIL ════════"
exit $FAIL
