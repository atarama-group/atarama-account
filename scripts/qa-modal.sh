#!/usr/bin/env bash
# QA E2E — modal "Cambiar contraseña" de /panel/user/seguridad (Atarama Account)
# Fase A: flujo real en navegador (login → tarjeta → modal → cambio → relogin)
# Fase B: API directa (validaciones, distinta-de-actual, rate limit tras reinicio)
set -u
cd /home/z/my-project
BASE=http://localhost:3000
QA=/tmp/qa
mkdir -p "$QA"
PASS=0; FAIL=0
ok() { echo "✅ PASS: $1"; PASS=$((PASS+1)); }
bad() { echo "❌ FAIL: $1"; FAIL=$((FAIL+1)); }

OLD_PWD='Qa!Prueba2026'
NEW_PWD='Nueva!Clave2026'

# Login por navegador con reintentos y REINICIO del demonio en cada intento
# (open solo no recupera pestañas wedged). Definida AQUÍ porque esta suite es
# autosuficiente y no importa qa-env.sh.
ui_login() {
  local U="$1" P="$2" i
  agent-browser cookies clear >/dev/null 2>&1
  for i in 1 2 3; do
    agent-browser close >/dev/null 2>&1   # reinicia el demonio
    agent-browser open "$BASE" >/dev/null 2>&1
    agent-browser find role button click --name "Aceptar" >/dev/null 2>&1 || true   # el banner de cookies reaparece tras cookies clear: hay que aceptarlo ANTES de Entrar
    agent-browser find role button click --name "Entrar" >/dev/null 2>&1
    agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1   # el modal debe estar abierto E HIDRATADO antes de llenar (en dev, React tarda)
    agent-browser find label "Username" fill "$U" >/dev/null 2>&1
    agent-browser find label "Contraseña" fill "$P" >/dev/null 2>&1
    agent-browser press Enter >/dev/null 2>&1
    agent-browser wait --url "panel" --timeout 30000 >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

# ─────────────────────────── 0) Limpieza inicial ───────────────────────────
cleanup_user() {
  bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
try {
  await c.connect();
  const r = await c.query(`DELETE FROM "User" WHERE username = $1`, ["qa_modal"]);
  console.log(r.rowCount ? "qa_modal eliminado" : "qa_modal no existia");
} catch (e) { console.log("limpieza falló:", e.message); }
finally { await c.end(); }' 2>/dev/null | tail -1
}
cleanup_user

# ─────────────────────────── 1) Arrancar servidor ──────────────────────────
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null; sleep 2
setsid bash -c 'exec bun run dev > /dev/null 2>&1' &
READY=0
for i in $(seq 1 60); do
  curl -s --max-time 2 "$BASE/api" 2>/dev/null | rg -q '"ok":true' && { READY=1; break; }
  sleep 1
done
[ "$READY" = 1 ] && ok "servidor arriba" || { bad "servidor no arrancó"; exit 1; }
curl -s "$BASE/api" | rg -q '"schema":"ok"' && ok "health: schema ok" || bad "health: schema falta"

# ─────────────────────────── 2) Registro del usuario QA ────────────────────
R=$(curl -s -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"username\":\"qa_modal\",\"password\":\"$OLD_PWD\",\"acepta_terminos\":true}")
echo "$R" | rg -q '"error"' && bad "registro qa_modal: $R" || ok "registro qa_modal"

# ─────────────────────────── FASE A: navegador ─────────────────────────────
ui_login "qa_modal" "$OLD_PWD" && ok "login y redirección al panel" || bad "no llegó al panel: $(agent-browser get url)"

# Ir a Seguridad y verificar la tarjeta compacta (sin formulario inline)
agent-browser open "$BASE/panel/user/seguridad" >/dev/null 2>&1
agent-browser wait --text "Protege el acceso" --timeout 30000 >/dev/null 2>&1 \
  && ok "página Seguridad cargada (logueado)" || bad "Seguridad no cargó (¿nos redirigió?): $(agent-browser get url)"
agent-browser get count "form" | rg -q '^0$' && ok "Seguridad sin formulario inline (solo tarjeta)" \
  || bad "aún hay <form> inline en la página"
agent-browser get count "#current-password" | rg -q '^0$' && ok "no hay #current-password hasta abrir el modal" \
  || bad "el campo actual ya existe sin abrir el modal"
agent-browser screenshot "$QA/00-tarjeta-seguridad.png" >/dev/null 2>&1

# Abrir el modal
agent-browser find role button click --name "Cambiar contraseña" >/dev/null 2>&1
agent-browser wait --text "Te pediremos la actual" --timeout 30000 >/dev/null 2>&1
agent-browser get count "#current-password" | rg -q '^1$' && ok "modal abre con el campo de contraseña actual" \
  || bad "el modal no abrió"

# A1) contraseña actual incorrecta → toast de error y modal sigue abierto
agent-browser find label "Contraseña actual" fill "Mala!Clave999" >/dev/null 2>&1
agent-browser find label "Contraseña nueva" fill "$NEW_PWD" >/dev/null 2>&1
agent-browser find role button click --name "Guardar contraseña nueva" >/dev/null 2>&1
agent-browser wait --text "no es correcta" --timeout 30000 >/dev/null 2>&1 && \
  ok "A1: contraseña actual incorrecta → error" || bad "A1: no se vio el error de contraseña actual"
agent-browser get count "#current-password" | rg -q '^1$' && ok "A1: modal sigue abierto tras el error" \
  || bad "A1: el modal se cerró con error"

# A2) contraseña nueva débil → botón deshabilitado (sin request)
agent-browser find label "Contraseña actual" fill "$OLD_PWD" >/dev/null 2>&1
agent-browser find label "Contraseña nueva" fill "debil" >/dev/null 2>&1
DISABLED=$(agent-browser snapshot -i | rg 'Guardar contraseña nueva' | rg -c 'disabled')
[ "$DISABLED" -ge 1 ] 2>/dev/null && ok "A2: contraseña débil → botón deshabilitado" \
  || bad "A2: botón activo con contraseña débil"

# A3) nueva igual a la actual → aviso y botón deshabilitado
agent-browser find label "Contraseña nueva" fill "$OLD_PWD" >/dev/null 2>&1
COUNT_WARN=$(agent-browser snapshot -c | rg -c 'debe ser distinta')
DISABLED2=$(agent-browser snapshot -i | rg 'Guardar contraseña nueva' | rg -c 'disabled')
{ [ "$COUNT_WARN" -ge 1 ] 2>/dev/null && [ "$DISABLED2" -ge 1 ] 2>/dev/null; } && \
  ok "A3: nueva igual a actual → aviso + botón off" || bad "A3: no se detectó el bloqueo por repetición"

# A4) modo generado: la contraseña aparece y el botón se habilita
agent-browser find role button click --name "La genera Atarama" >/dev/null 2>&1
sleep 2
GEN_LEN=$(agent-browser eval "document.querySelector('input[aria-label=\"Contraseña generada\"]')?.value?.length || 0" | tr -d '"')
[ "$GEN_LEN" -ge 8 ] 2>/dev/null && ok "A4: generador crea contraseña de $GEN_LEN caracteres" \
  || bad "A4: el generador no creó contraseña (len=$GEN_LEN)"
agent-browser screenshot "$QA/01-modal-generado.png" >/dev/null 2>&1

# A5) volver a manual → campo limpio, escribir la nueva y guardar
agent-browser find role button click --name "La escribo yo" >/dev/null 2>&1
sleep 1
LEN_AFTER_SWITCH=$(agent-browser eval "document.querySelector('#new-password')?.value?.length || 0" | tr -d '"')
[ "$LEN_AFTER_SWITCH" = "0" ] 2>/dev/null && ok "A5a: al cambiar de modo la nueva se limpia" \
  || bad "A5a: quedó residuo al cambiar de modo (len=$LEN_AFTER_SWITCH)"
agent-browser find label "Contraseña nueva" fill "$NEW_PWD" >/dev/null 2>&1
agent-browser find role button click --name "Guardar contraseña nueva" >/dev/null 2>&1
agent-browser wait --text "Contraseña actualizada" --timeout 30000 >/dev/null 2>&1 && \
  ok "A5b: cambio de contraseña exitoso (toast)" || bad "A5b: no apareció el toast de éxito"
sleep 1
agent-browser screenshot "$QA/02-exito.png" >/dev/null 2>&1
agent-browser get count "#current-password" | rg -q '^0$' && ok "A5c: el modal se cerró al guardar" \
  || bad "A5c: el modal no se cerró"

# A6) reabrir → campos vacíos (reset al cerrar)
agent-browser find role button click --name "Cambiar contraseña" >/dev/null 2>&1
agent-browser wait --text "Te pediremos la actual" --timeout 30000 >/dev/null 2>&1
CUR_LEN=$(agent-browser eval "document.querySelector('#current-password')?.value?.length || 0" | tr -d '"')
agent-browser press Escape >/dev/null 2>&1
sleep 1
[ "$CUR_LEN" = "0" ] 2>/dev/null && ok "A6: al reabrir, campos vacíos (reset)" \
  || bad "A6: campos con residuo al reabrir (len=$CUR_LEN)"

# A7) cerrar sesión, probar contraseña VIEJA (debe fallar) y NUEVA (debe entrar)
agent-browser find role button click --name "Salir" >/dev/null 2>&1
agent-browser wait --url "localhost:3000/" --timeout 30000 >/dev/null 2>&1 || true
agent-browser wait --text "Hola Mundo" --timeout 30000 >/dev/null 2>&1
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
    agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1   # el modal debe estar abierto E HIDRATADO antes de llenar (en dev, React tarda)
agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1
agent-browser find label "Username" fill "qa_modal" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$OLD_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --text "No pudimos entrar" --timeout 30000 >/dev/null 2>&1 && \
  ok "A7a: la contraseña VIEJA ya no entra" || bad "A7a: la vieja todavía funcionó"
agent-browser find label "Contraseña" fill "$NEW_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --url "panel" --timeout 30000 >/dev/null 2>&1
agent-browser get url | rg -q 'panel' && ok "A7b: la contraseña NUEVA entra" || bad "A7b: la nueva no entró"

# ─────────────────── FASE B: API directa (reinicio del server) ─────────────
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null; sleep 2
setsid bash -c 'exec bun run dev > /dev/null 2>&1' &
for i in $(seq 1 60); do
  curl -s --max-time 2 "$BASE/api" 2>/dev/null | rg -q '"ok":true' && break; sleep 1
done

# Login por API con cookie jar: los endpoints exigen sesión activa
JAR=/tmp/qa-jar.txt
rm -f "$JAR"
L=$(curl -s -c "$JAR" -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"qa_modal\",\"password\":\"$NEW_PWD\",\"acepta_terminos\":true}")
echo "$L" | rg -q '"error"' && bad "login API: $L" || ok "login API con cookie jar"

api() { curl -s -b "$JAR" -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/change-password" \
  -H 'Content-Type: application/json' -d "$1"; }
BODY_OK="{\"currentPassword\":\"$NEW_PWD\",\"newPassword\":\"Final!Clave2026\"}"

C=$(api "{\"currentPassword\":\"Incorrecta!1\",\"newPassword\":\"Final!Clave2026\"}")
[ "$C" = 400 ] && ok "B1: current incorrecta → 400" || bad "B1: esperaba 400, llegó $C"

C=$(api "{\"currentPassword\":\"$NEW_PWD\",\"newPassword\":\"$NEW_PWD\"}")
[ "$C" = 400 ] && ok "B2: nueva igual a actual → 400" || bad "B2: esperaba 400, llegó $C"

C=$(api "{\"currentPassword\":\"$NEW_PWD\",\"newPassword\":\"debil\"}")
[ "$C" = 400 ] && ok "B3: nueva débil → 400 (zod)" || bad "B3: esperaba 400, llegó $C"

C=$(curl -s -b "$JAR" -X POST "$BASE/api/auth/change-password" -H 'Content-Type: application/json' \
  -d "$BODY_OK" -w '\n%{http_code}')
echo "$C" | tail -1 | rg -q 200 && ok "B4: cambio válido → 200" || bad "B4: esperaba 200, llegó $C"

C1=$(api "{\"currentPassword\":\"Mal!Esta1\",\"newPassword\":\"Otra!Clave99\"}")
C2=$(api "{\"currentPassword\":\"Mal!Esta1\",\"newPassword\":\"Otra!Clave99\"}")
if [ "$C1" != 429 ] && [ "$C2" = 429 ]; then ok "B5: rate limit → 429 al sexto intento"; \
  else bad "B5: rate limit raro (C1=$C1 C2=$C2)"; fi

# ─────────────────────────── 3) Limpieza final ─────────────────────────────
cleanup_user
agent-browser close >/dev/null 2>&1
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null

echo ""
echo "════════ RESULTADO: $PASS PASS / $FAIL FAIL ════════"
exit $FAIL
