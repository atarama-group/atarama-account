#!/usr/bin/env bash
# QA E2E — Verificación en dos pasos (2FA TOTP) (Atarama Account)
# Fase A: API — setup/enable/deshabilitar/regenerar, reto del login, códigos de
#         recuperación de un solo uso, historial.
# Fase B: navegador — paso 2FA en el login, activar con QR desde la UI,
#         desactivar desde la UI.
# Fase C: rate limit del endpoint de verificación.
set -u
cd /home/z/my-project
BASE=http://localhost:3000
QA=/tmp/qa
mkdir -p "$QA"
PASS=0; FAIL=0
ok() { echo "✅ PASS: $1"; PASS=$((PASS+1)); }
bad() { echo "❌ FAIL: $1"; FAIL=$((FAIL+1)); }

PWDQ='Qa!DosPasos2026'
U='qa_2fa'
JAR=/tmp/qa-jar-2fa

# Código TOTP vigente para un secreto base32 (otpauth, misma lib que el server)
totp() { node -e "const {TOTP}=require('otpauth'); console.log(new TOTP({secret:process.argv[1],digits:6,period:30,algorithm:'SHA1'}).generate())" "$1" 2>/dev/null; }

jq_get() { echo "$1" | bun -e 'const d=await new Response(Bun.stdin.stream()).json(); const v=eval("d." + process.argv.at(-1)); console.log(v === undefined ? "" : String(v))' "$2" 2>/dev/null; }

cleanup_user() {
  bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
try {
  await c.connect();
  const u = await c.query(`DELETE FROM "User" WHERE username = $1 RETURNING id`, ["qa_2fa"]);
  if (u.rows[0]) {
    const id = u.rows[0].id;
    await c.query(`DELETE FROM "Session" WHERE "userId" = $1`, [id]);
    await c.query(`DELETE FROM "ActivityLog" WHERE "userId" = $1`, [id]);
    await c.query(`DELETE FROM "RecoveryCode" WHERE "userId" = $1`, [id]);
    console.log("qa_2fa eliminado (con sesiones, actividad y códigos)");
  } else console.log("qa_2fa no existía");
  await c.end();
} catch (e) { console.log("limpieza falló:", e.message); await c.end().catch(()=>{}); }
'
}
cleanup_user

# ── Arrancar servidor ────────────────────────────────────────────────────────
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null; sleep 2
setsid bash -c 'exec bun run dev > /dev/null 2>&1' &
for i in $(seq 1 60); do
  curl -s --max-time 2 "$BASE/api" 2>/dev/null | rg -q '"ok":true' && break; sleep 1
done
curl -s "$BASE/api" | rg -q '"schema":"ok"' && ok "servidor arriba + schema ok" || { bad "servidor"; exit 1; }

# ══ FASE A: API ══════════════════════════════════════════════════════════════
rm -f "$JAR"*
R=$(curl -s -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}" -c "$JAR")
echo "$R" | rg -q '"username"' && ok "registro $U" || bad "registro: $R"

S=$(curl -s -b "$JAR" "$BASE/api/auth/2fa/status")
[ "$(jq_get "$S" enabled)" = "false" ] && [ "$(jq_get "$S" recoveryCodesLeft)" = "0" ] \
  && ok "estado inicial: desactivada, 0 códigos" || bad "estado inicial: $S"

SETUP=$(curl -s -X POST -b "$JAR" "$BASE/api/auth/2fa/setup")
SEC=$(jq_get "$SETUP" secret); URI=$(jq_get "$SETUP" otpauthUri)
[ ${#SEC} -ge 32 ] && echo "$URI" | rg -q 'otpauth://totp/Atarama:qa_2fa' \
  && ok "setup: secreto base32 + URI otpauth correcta" || bad "setup: len=${#SEC} uri=$URI"

C=$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JAR" -H 'Content-Type: application/json' \
  "$BASE/api/auth/2fa/enable" -d '{"code":"000001"}')
[ "$C" = 400 ] && ok "enable con código erróneo → 400" || bad "enable erróneo: $C"

T=$(totp "$SEC")
EN=$(curl -s -X POST -b "$JAR" -H 'Content-Type: application/json' "$BASE/api/auth/2fa/enable" -d "{\"code\":\"$T\"}")
RC=$(jq_get "$EN" "recoveryCodes.length"); RC0=$(jq_get "$EN" "recoveryCodes[0]")
[ "$RC" = "10" ] && echo "$RC0" | rg -q '^[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}$' \
  && ok "enable: 10 códigos de recuperación formato XXXX-XXXX" || bad "enable: RC=$RC c0=$RC0"

S=$(curl -s -b "$JAR" "$BASE/api/auth/2fa/status")
[ "$(jq_get "$S" enabled)" = "true" ] && [ "$(jq_get "$S" recoveryCodesLeft)" = "10" ] \
  && ok "estado: activada con 10 códigos" || bad "estado tras enable: $S"

# Login con 2FA: reto sin cookie y /me cerrado
rm -f "$JAR"-l1
L=$(curl -s -c "$JAR"-l1 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
CH=$(jq_get "$L" challenge)
echo "$L" | rg -q '"twoFactorRequired":true' && [ -n "$CH" ] \
  && ok "login: pide segundo paso (twoFactorRequired + reto)" || bad "login 2fa: $L"
rg -q atarama_session "$JAR"-l1 && bad "login 2FA: creó cookie SIN verificar código" \
  || ok "login 2FA: aún no hay sesión (sin cookie)"
C=$(curl -s -b "$JAR"-l1 -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 401 ] && ok "/me con solo contraseña → 401" || bad "me tras reto: $C"

C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -d "{\"challenge\":\"$CH.tocado\",\"code\":\"123456\"}")
[ "$C" = 401 ] && ok "reto manipulado → 401" || bad "reto manipulado: $C"

C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -d "{\"challenge\":\"$CH\",\"code\":\"000002\"}")
[ "$C" = 401 ] && ok "código TOTP erróneo → 401" || bad "verify erróneo: $C"

T=$(totp "$SEC")
V=$(curl -s -c "$JAR"-l1 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -d "{\"challenge\":\"$CH\",\"code\":\"$T\"}")
echo "$V" | rg -q "\"username\":\"$U\"" && ok "verify con TOTP correcto → entra" || bad "verify: $V"
C=$(curl -s -b "$JAR"-l1 -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 200 ] && ok "/me tras verify → 200" || bad "me tras verify: $C"

# Códigos de recuperación: 1er uso vale, reutilización no, contador baja
L=$(curl -s -c "$JAR"-l2 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
CH2=$(jq_get "$L" challenge); R1=$(jq_get "$EN" "recoveryCodes[0]")
V=$(curl -s -c "$JAR"-l2 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -d "{\"challenge\":\"$CH2\",\"recoveryCode\":\"$R1\"}")
echo "$V" | rg -q '"username"' && ok "recuperación: 1er uso entra" || bad "recuperación 1er uso: $V"

L=$(curl -s -c "$JAR"-l3 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
CH3=$(jq_get "$L" challenge)
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -d "{\"challenge\":\"$CH3\",\"recoveryCode\":\"$R1\"}")
[ "$C" = 401 ] && ok "recuperación: reutilización → 401 (un solo uso)" || bad "reuso: $C"

L=$(curl -s -c "$JAR"-l4 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
CH4=$(jq_get "$L" challenge); R2=$(jq_get "$EN" "recoveryCodes[1]")
V=$(curl -s -c "$JAR"-l4 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -d "{\"challenge\":\"$CH4\",\"recoveryCode\":\"$R2\"}")
echo "$V" | rg -q '"username"' && ok "recuperación: otro código distinto entra" || bad "recuperación 2º: $V"

S=$(curl -s -b "$JAR" "$BASE/api/auth/2fa/status")
[ "$(jq_get "$S" recoveryCodesLeft)" = "8" ] && ok "contador: quedan 8 códigos" || bad "contador: $S"

# Desactivar: exige contraseña correcta + código correcto
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JAR" -H 'Content-Type: application/json' \
  "$BASE/api/auth/2fa/disable" -d "{\"password\":\"Mala!Clave1\",\"code\":\"$T\"}")
[ "$C" = 400 ] && ok "desactivar con contraseña errónea → 400" || bad "disable pass: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JAR" -H 'Content-Type: application/json' \
  "$BASE/api/auth/2fa/disable" -d "{\"password\":\"$PWDQ\",\"code\":\"000003\"}")
[ "$C" = 400 ] && ok "desactivar con código erróneo → 400" || bad "disable código: $C"
T=$(totp "$SEC")
D=$(curl -s -X POST -b "$JAR" -H 'Content-Type: application/json' \
  "$BASE/api/auth/2fa/disable" -d "{\"password\":\"$PWDQ\",\"code\":\"$T\"}")
echo "$D" | rg -q '"ok":true' && ok "desactivar: contraseña + TOTP → ok" || bad "disable: $D"

S=$(curl -s -b "$JAR" "$BASE/api/auth/2fa/status")
[ "$(jq_get "$S" enabled)" = "false" ] && [ "$(jq_get "$S" recoveryCodesLeft)" = "0" ] \
  && ok "estado tras desactivar: sin 2FA y 0 códigos" || bad "estado post-disable: $S"

rm -f "$JAR"-l5
L=$(curl -s -c "$JAR"-l5 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
echo "$L" | rg -q '"username"' && ! echo "$L" | rg -q twoFactorRequired \
  && ok "sin 2FA el login entra directo (sin reto)" || bad "login post-disable: $L"

# Re-activar y regenerar códigos: los viejos mueren
SETUP=$(curl -s -X POST -b "$JAR" "$BASE/api/auth/2fa/setup"); SEC=$(jq_get "$SETUP" secret)
T=$(totp "$SEC")
curl -s -X POST -b "$JAR" -H 'Content-Type: application/json' "$BASE/api/auth/2fa/enable" \
  -d "{\"code\":\"$T\"}" >/dev/null
T=$(totp "$SEC")
REG=$(curl -s -X POST -b "$JAR" -H 'Content-Type: application/json' \
  "$BASE/api/auth/2fa/regenerate" -d "{\"password\":\"$PWDQ\",\"code\":\"$T\"}")
[ "$(jq_get "$REG" "recoveryCodes.length")" = "10" ] && ok "regenerar: 10 códigos nuevos" || bad "regenerate: $REG"

L=$(curl -s -c "$JAR"-l6 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
CH6=$(jq_get "$L" challenge); RV=$(jq_get "$EN" "recoveryCodes[2]")
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -d "{\"challenge\":\"$CH6\",\"recoveryCode\":\"$RV\"}")
[ "$C" = 401 ] && ok "los códigos ANTIGUOS ya no valen → 401" || bad "código viejo: $C"

L=$(curl -s -c "$JAR"-l7 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
CH7=$(jq_get "$L" challenge); RN=$(jq_get "$REG" "recoveryCodes[0]")
V=$(curl -s -c "$JAR"-l7 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -d "{\"challenge\":\"$CH7\",\"recoveryCode\":\"$RN\"}")
echo "$V" | rg -q '"username"' && ok "los códigos NUEVOS valen" || bad "código nuevo: $V"

A=$(curl -s -b "$JAR" "$BASE/api/auth/activity")
for ev in 2fa_enabled 2fa_disabled 2fa_recovery_regenerated; do
  echo "$A" | rg -q "\"type\":\"$ev\"" && ok "historial registra '$ev'" || bad "historial sin '$ev'"
done
echo "$A" | rg -q 'con verificación en dos pasos' \
  && ok "historial: login con 2FA queda detallado" || bad "historial sin login 2FA"

# ══ FASE B: navegador ════════════════════════════════════════════════════════
agent-browser open "$BASE" >/dev/null 2>&1
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1
agent-browser find label "Username" fill "$U" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$PWDQ" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
# El input #login-2fa SOLO existe en el paso 2FA (test por elemento, no por texto)
agent-browser wait --fn "document.getElementById('login-2fa') !== null" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: tras credenciales aparece el paso 2FA" || bad "UI: no aparece el paso 2FA"

T=$(totp "$SEC")
agent-browser find label "Código de verificación" fill "$T" >/dev/null 2>&1
agent-browser wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Verificar y entrar') && !b.disabled)" --timeout 10000 >/dev/null 2>&1
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Verificar y entrar'))?.click()" >/dev/null 2>&1
agent-browser wait --url "my-account" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: verify con TOTP entra al panel" || bad "UI: no entró tras verify"

agent-browser open "$BASE/my-account/seguridad" >/dev/null 2>&1
agent-browser wait --text "Verificación en dos pasos" --timeout 30000 >/dev/null 2>&1
# El botón "Regenerar" solo se renderiza con 2FA activa (el historial también
# contiene la palabra "activada": no vale ese texto como test).
agent-browser wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Regenerar'))" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: tarjeta muestra 2FA activada" || bad "UI: sin badge activada"

# Desactivar desde la UI: modal contraseña + código
agent-browser find role button click --name "Desactivar" >/dev/null 2>&1
agent-browser wait --text "contraseña y un código" --timeout 30000 >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$PWDQ" >/dev/null 2>&1
T=$(totp "$SEC")
agent-browser find label "Código de la app o de recuperación" fill "$T" >/dev/null 2>&1
agent-browser wait --fn "[...document.querySelectorAll('form button')].some(b => b.textContent.includes('Desactivar') && !b.disabled)" --timeout 10000 >/dev/null 2>&1
agent-browser eval "[...document.querySelectorAll('form button')].find(b => b.textContent.includes('Desactivar'))?.click()" >/dev/null 2>&1
agent-browser wait --text "Añade un segundo candado" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: desactivada desde el modal (vuelve el botón Activar)" || bad "UI: no se desactivó"

# Activar desde la UI: modal QR → código → códigos de recuperación.
# El botón se deshabilita mientras carga el estado: esperar a que esté ACTIVO
# antes de pulsarlo (un click sobre un disabled no hace nada).
agent-browser wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.trim() === 'Activar' && !b.disabled)" --timeout 30000 >/dev/null 2>&1
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.textContent.trim() === 'Activar')?.click()" >/dev/null 2>&1
agent-browser wait --text "Paso 1 de 2" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: modal de alta con QR abierto" || bad "UI: modal de alta no abrió"
agent-browser screenshot "$QA/20-2fa-qr.png" >/dev/null 2>&1
SECUI=$(agent-browser eval "[...document.querySelectorAll('code')].map(c => c.textContent.trim()).find(t => t.length >= 32)" 2>/dev/null | tail -1 | tr -d '"')
echo "$SECUI" > "$QA/secui.txt"
echo "$SECUI" | rg -q '^[A-Z2-7]{32}$' && ok "UI: secreto visible para alta manual (base32 de 32)" || bad "UI: secreto no visible/inválido: '$SECUI'"
T=$(totp "$SECUI")
agent-browser find label "Código de 6 dígitos" fill "$T" >/dev/null 2>&1
agent-browser wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Confirmar y activar') && !b.disabled)" --timeout 10000 >/dev/null 2>&1
agent-browser eval "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Confirmar y activar'))?.click()" >/dev/null 2>&1
agent-browser wait --text "Paso 2 de 2" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: activada y muestra códigos de recuperación" || bad "UI: sin pantalla de códigos"
NC=$(agent-browser eval "[...document.querySelectorAll('code')].filter(c => c.textContent.includes('-')).length" 2>/dev/null | tail -1 | tr -d '"')
[ "$NC" = "10" ] && ok "UI: 10 códigos de recuperación en el grid" || bad "UI: códigos=$NC"
agent-browser screenshot "$QA/21-2fa-codigos.png" >/dev/null 2>&1
agent-browser find role button click --name "Ya los guardé" >/dev/null 2>&1
# Solo con 2FA activa se renderiza "Regenerar códigos" (el historial también
# contiene la palabra "activada": no vale ese texto como test).
agent-browser wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Regenerar'))" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: tras el alta queda activada con contador" || bad "UI: alta no completada"

# ══ FASE C: rate limit de /2fa/verify ════════════════════════════════════════
L=$(curl -s -c "$JAR"-lc -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\"}")
CHC=$(jq_get "$L" challenge)
BURST=""
for i in 1 2 3 4 5 6; do
  C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
    -H 'Content-Type: application/json' -d "{\"challenge\":\"$CHC\",\"code\":\"000009\"}")
  BURST="$BURST $C"
done
echo "$BURST" | rg -q 429 && ok "fase C: ráfaga de códigos erróneos → 429 ($BURST)" \
  || bad "fase C: sin 429 en la ráfaga ($BURST)"

# ── Limpieza ─────────────────────────────────────────────────────────────────
cleanup_user
agent-browser close >/dev/null 2>&1
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null

echo ""
echo "════════ RESULTADO: $PASS PASS / $FAIL FAIL ════════"
exit $FAIL
