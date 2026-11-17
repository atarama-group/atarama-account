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
ab() { timeout 30 agent-browser "$@"; }  # el navegador headless a veces se cuelga: nunca mas de 30 s por comando
ok() { echo "✅ PASS: $1"; PASS=$((PASS+1)); }
bad() { echo "❌ FAIL: $1"; FAIL=$((FAIL+1)); }

PWDQ='Qa!DosPasos2026'
U='qa_2fa'
JAR=/tmp/qa-jar-2fa

# Código TOTP vigente para un secreto base32 (otpauth, misma lib que el server)
totp() { node -e "const {TOTP}=require('otpauth'); console.log(new TOTP({secret:process.argv[1],digits:6,period:30,algorithm:'SHA1'}).generate())" "$1" 2>/dev/null; }
# Igual pero para un paso DESPLAZADO: totp_at <secreto> <segundos_desde_ahora>
totp_at() { node -e "const {TOTP}=require('otpauth'); console.log(new TOTP({secret:process.argv[1],digits:6,period:30,algorithm:'SHA1'}).generate({timestamp:Date.now()+Number(process.argv[2])*1000}))" "$1" "$2" 2>/dev/null; }
# Código del SIGUIENTE periodo de forma DETERMINISTA (1 s dentro del periodo
# siguiente). totp_at(…, 40) era un flake latente: si el relleno caía en el
# segundo ≥20 del periodo, +40 pedía counter+2 y la ventana ±1 lo rechazaba.
totp_next() { node -e "const {TOTP}=require('otpauth'); console.log(new TOTP({secret:process.argv[1],digits:6,period:30,algorithm:'SHA1'}).generate({timestamp:(Math.floor(Date.now()/30000)+1)*30000+1000}))" "$1" 2>/dev/null; }
# Valor de una columna de la BD (para comprobar el cifrado en reposo)
dbval() { bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
await c.connect();
const r = await c.query(process.argv.at(-1));
console.log(r.rows[0] ? String(Object.values(r.rows[0])[0]) : "");
await c.end();' "$1" 2>/dev/null; }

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
# MATA TAMBIÉN el standalone de la suite anterior: si sobrevive, sigue en el
# :3000 y el rm -rf .next de abajo borra los ficheros que está sirviendo
# (500s a mitad de suite, exactamente lo que pasaba al encadenar suites).
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
rm -rf .next; sleep 1
setsid bash -c 'exec bun run dev > /dev/null 2>&1' &
for i in $(seq 1 60); do
  curl -s --max-time 2 "$BASE/api" 2>/dev/null | rg -q '"ok":true' && break; sleep 1
done
curl -s "$BASE/api" | rg -q '"schema":"ok"' && ok "servidor arriba + schema ok" || { bad "servidor"; exit 1; }

# ══ FASE A: API ══════════════════════════════════════════════════════════════
rm -f "$JAR"*
R=$(curl -s -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}" -c "$JAR")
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

# El secreto descansa CIFRADO en BD (AES-256-GCM): ni rastro del base32 en claro.
ENC=$(dbval "SELECT \"twoFactorSecret\" FROM \"User\" WHERE username = 'qa_2fa'")
echo "$ENC" | rg -q '^v1:' && [ -n "$SEC" ] && ! echo "$ENC" | rg -qF "$SEC" \
  && ok "secreto TOTP cifrado en BD (prefijo v1:, sin base32 en claro)" \
  || bad "secreto en claro o corrupto: ${ENC:0:16}…"

# Login con 2FA: reto sin cookie y /me cerrado
rm -f "$JAR"-l1
L=$(curl -s -c "$JAR"-l1 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.1' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CH=$(jq_get "$L" challenge)
echo "$L" | rg -q '"twoFactorRequired":true' && [ -n "$CH" ] \
  && ok "login: pide segundo paso (twoFactorRequired + reto)" || bad "login 2fa: $L"
rg -q atarama_session "$JAR"-l1 && bad "login 2FA: creó cookie SIN verificar código" \
  || ok "login 2FA: aún no hay sesión (sin cookie)"
C=$(curl -s -b "$JAR"-l1 -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 401 ] && ok "/me con solo contraseña → 401" || bad "me tras reto: $C"

C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -H 'X-Forwarded-For: 4.4.4.1' \
  -d "{\"challenge\":\"$CH.tocado\",\"code\":\"123456\"}")
[ "$C" = 401 ] && ok "reto manipulado → 401" || bad "reto manipulado: $C"

C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -H 'X-Forwarded-For: 4.4.4.1' \
  -d "{\"challenge\":\"$CH\",\"code\":\"000002\"}")
[ "$C" = 401 ] && ok "código TOTP erróneo → 401" || bad "verify erróneo: $C"

T=$(totp "$SEC")
V=$(curl -s -c "$JAR"-l1 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 4.4.4.1' \
  -d "{\"challenge\":\"$CH\",\"code\":\"$T\"}")
echo "$V" | rg -q "\"username\":\"$U\"" && ok "verify con TOTP correcto → entra" || bad "verify: $V"
C=$(curl -s -b "$JAR"-l1 -o /dev/null -w '%{http_code}' "$BASE/api/auth/me")
[ "$C" = 200 ] && ok "/me tras verify → 200" || bad "me tras verify: $C"

# Anti-replay: el MISMO código ya consumido no vuelve a abrir la puerta,
# ni siquiera dentro de su ventana de validez (±1 paso, 90 s).
L=$(curl -s -c "$JAR"-lr -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.2' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CHR=$(jq_get "$L" challenge)
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -H 'X-Forwarded-For: 4.4.4.2' \
  -d "{\"challenge\":\"$CHR\",\"code\":\"$T\"}")
[ "$C" = 401 ] && ok "anti-replay: el mismo código de 30 s → 401" || bad "replay aceptado: $C"

# Un código del paso SIGUIENTE (+30 s) sí vale: la ventana sigue viva.
T2=$(totp_at "$SEC" 30)
L=$(curl -s -c "$JAR"-lr2 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.3' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CHR2=$(jq_get "$L" challenge)
V=$(curl -s -c "$JAR"-lr2 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 4.4.4.2' \
  -d "{\"challenge\":\"$CHR2\",\"code\":\"$T2\"}")
echo "$V" | rg -q '"username"' && ok "anti-replay: código del paso siguiente → entra" || bad "paso siguiente: $V"

# Códigos de recuperación: 1er uso vale, reutilización no, contador baja
L=$(curl -s -c "$JAR"-l2 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.4' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CH2=$(jq_get "$L" challenge); R1=$(jq_get "$EN" "recoveryCodes[0]")
V=$(curl -s -c "$JAR"-l2 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 4.4.4.3' \
  -d "{\"challenge\":\"$CH2\",\"recoveryCode\":\"$R1\"}")
echo "$V" | rg -q '"username"' && ok "recuperación: 1er uso entra" || bad "recuperación 1er uso: $V"

L=$(curl -s -c "$JAR"-l3 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.5' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CH3=$(jq_get "$L" challenge)
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -H 'X-Forwarded-For: 4.4.4.4' \
  -d "{\"challenge\":\"$CH3\",\"recoveryCode\":\"$R1\"}")
[ "$C" = 401 ] && ok "recuperación: reutilización → 401 (un solo uso)" || bad "reuso: $C"

L=$(curl -s -c "$JAR"-l4 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.6' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CH4=$(jq_get "$L" challenge); R2=$(jq_get "$EN" "recoveryCodes[1]")
V=$(curl -s -c "$JAR"-l4 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 4.4.4.5' \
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
  -H 'X-Forwarded-For: 3.3.3.7' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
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
  -H 'X-Forwarded-For: 3.3.3.8' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CH6=$(jq_get "$L" challenge); RV=$(jq_get "$EN" "recoveryCodes[2]")
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
  -H 'Content-Type: application/json' -H 'X-Forwarded-For: 4.4.4.6' \
  -d "{\"challenge\":\"$CH6\",\"recoveryCode\":\"$RV\"}")
[ "$C" = 401 ] && ok "los códigos ANTIGUOS ya no valen → 401" || bad "código viejo: $C"

L=$(curl -s -c "$JAR"-l7 -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.9' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CH7=$(jq_get "$L" challenge); RN=$(jq_get "$REG" "recoveryCodes[0]")
V=$(curl -s -c "$JAR"-l7 -X POST "$BASE/api/auth/2fa/verify" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 4.4.4.7' \
  -d "{\"challenge\":\"$CH7\",\"recoveryCode\":\"$RN\"}")
echo "$V" | rg -q '"username"' && ok "los códigos NUEVOS valen" || bad "código nuevo: $V"

A=$(curl -s -b "$JAR" "$BASE/api/auth/activity")
for ev in 2fa_enabled 2fa_disabled 2fa_recovery_regenerated; do
  echo "$A" | rg -q "\"type\":\"$ev\"" && ok "historial registra '$ev'" || bad "historial sin '$ev'"
done
echo "$A" | rg -q 'con verificación en dos pasos' \
  && ok "historial: login con 2FA queda detallado" || bad "historial sin login 2FA"

# ══ FASE B: navegador ════════════════════════════════════════════════════════
# El navegador headless a veces arranca en about:blank (pestaña "wedged"):
# volver a navegar lo recupera. Reintenta hasta ver la landing.
for i in 1 2 3; do
  ab open "$BASE" >/dev/null 2>&1
  ab wait --text "Atarama Account" --timeout 20000 >/dev/null 2>&1 && break
  ab close >/dev/null 2>&1
done
# Pre-calienta TAMBIÉN la landing por HTTP: en dev frío la PRIMERA compilación
# de la página (SSR + chunks) puede superar los 3 reintentos del navegador y
# toda la fase B cascaba (H7: además de la línea corrupta del paso 2FA).
curl -s -o /dev/null --max-time 90 "$BASE/" || true
curl -s -o /dev/null --max-time 90 "$BASE/panel/user/seguridad" || true
ab find role button click --name "Entrar" >/dev/null 2>&1
ab wait --text "Username" --timeout 30000 >/dev/null 2>&1
# Pre-calienta el login por API antes del navegador: en dev frío la PRIMERA
# compilación del POST /api/auth/login puede superar los reintentos del
# navegador. Con este curl, el POST llega ya compilado (falla a propósito:
# la cuenta no existe, pero la ruta queda montada).
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 10.9.60.1' -d '{"username":"warmup-no-existe","password":"Warmup1a!","acepta_terminos":true}' || true
sleep 1
ab find label "Username" fill "$U" >/dev/null 2>&1
ab find label "Contraseña" fill "$PWDQ" >/dev/null 2>&1
# Submit con TRES caminos alternos y reintentos (flake ocasional del modal):
# Enter, click del submit del formulario y re-Enter. El input #login-2fa SOLO
# existe en el paso 2FA (test por elemento, no por texto).
LOGIN_STEP=0
for i in 1 2 3; do
  ab wait --fn "document.getElementById('login-2fa') !== null" --timeout 30000 >/dev/null 2>&1 && { LOGIN_STEP=1; break; }
  [ "$i" = "1" ] && ab press Enter >/dev/null 2>&1
  [ "$i" = "2" ] && ab eval "[...document.querySelectorAll('form button')].find(b => b.textContent.trim() === 'Entrar')?.click()" >/dev/null 2>&1
  [ "$i" = "3" ] && ab press Enter >/dev/null 2>&1
done
# H7 de la v5.1: esta línea estaba CORROMPIDA desde el ajuste del flake +40s
# (dos comandos fusionados con un redirect 2>ab y un \1 pegado): el wait
# resultante fallaba SIEMPRE y la aserción pintaba FAIL constante. Espera
# honesta en dos intentos (cada ab() tiene tope de 30 s del wrapper timeout).
STEP2FA=0
ab wait --fn "document.getElementById('login-2fa') !== null" --timeout 25000 >/dev/null 2>&1 && STEP2FA=1
if [ "$STEP2FA" = 0 ]; then
  ab wait --fn "document.getElementById('login-2fa') !== null" --timeout 20000 >/dev/null 2>&1 && STEP2FA=1
fi
[ "$STEP2FA" = 1 ] \
  && ok "UI: tras credenciales aparece el paso 2FA" || bad "UI: no aparece el paso 2FA"

T=$(totp "$SEC")
ab find label "Código de verificación" fill "$T" >/dev/null 2>&1
ab wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Verificar y entrar') && !b.disabled)" --timeout 30000 >/dev/null 2>&1
ab eval "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Verificar y entrar'))?.click()" >/dev/null 2>&1
ab wait --url "panel" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: verify con TOTP entra al panel" || bad "UI: no entró tras verify"

ab open "$BASE/panel/user/seguridad" >/dev/null 2>&1
# Misma resistencia: si la pestaña se quedó en blanco, reabrir.
for i in 1 2 3; do
  ab wait --text "Verificación en dos pasos" --timeout 20000 >/dev/null 2>&1 && break
  ab open "$BASE/panel/user/seguridad" >/dev/null 2>&1
done
# La tarjeta (ActionTile) muestra 2FA activa por su descripción «Te quedan…»;
# el botón "Regenerar" NO está en la página: vive dentro del modal de opciones
# que se abre al pulsar la tarjeta.
ab wait --text "Te quedan" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: tarjeta muestra 2FA activada" || bad "UI: sin badge activada"
ab eval "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Verificación en dos pasos'))?.click()" >/dev/null 2>&1
ab wait --text "Regenerar códigos de recuperación" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: modal de opciones de 2FA abierto" || bad "UI: sin modal de opciones"

# Desactivar desde la UI: opciones → modal contraseña + código
ab eval "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Desactivar'))?.click()" >/dev/null 2>&1
ab wait --text "contraseña y un código" --timeout 30000 >/dev/null 2>&1
ab find label "Contraseña" fill "$PWDQ" >/dev/null 2>&1
# Siguiente periodo: el ACTUAL ya fue consumido por las pruebas API de arriba
# (anti-replay atómico: el mismo código de este paso sería rechazado).
T=$(totp_next "$SEC")
ab find label "Código de la app o de recuperación" fill "$T" >/dev/null 2>&1
ab wait --fn "[...document.querySelectorAll('form button')].some(b => b.textContent.includes('Desactivar') && !b.disabled)" --timeout 30000 >/dev/null 2>&1
ab eval "[...document.querySelectorAll('form button')].find(b => b.textContent.includes('Desactivar'))?.click()" >/dev/null 2>&1
ab wait --text "Añade un segundo candado" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: desactivada desde el modal" || bad "UI: no se desactivó"

# Activar desde la UI: pulsar la tarjeta (la deshabilitada abre el alta) →
# modal QR → código → códigos de recuperación.
ab eval "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Verificación en dos pasos'))?.click()" >/dev/null 2>&1
ab wait --text "Paso 1 de 2" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: modal de alta con QR abierto" || bad "UI: modal de alta no abrió"
ab screenshot "$QA/20-2fa-qr.png" >/dev/null 2>&1
SECUI=$(ab eval "[...document.querySelectorAll('code')].map(c => c.textContent.trim()).find(t => t.length >= 32)" 2>/dev/null | tail -1 | tr -d '"')
echo "$SECUI" > "$QA/secui.txt"
echo "$SECUI" | rg -q '^[A-Z2-7]{32}$' && ok "UI: secreto visible para alta manual (base32 de 32)" || bad "UI: secreto no visible/inválido: '$SECUI'"
T=$(totp "$SECUI")
ab find label "Código de 6 dígitos" fill "$T" >/dev/null 2>&1
ab wait --fn "[...document.querySelectorAll('button')].some(b => b.textContent.includes('Confirmar y activar') && !b.disabled)" --timeout 30000 >/dev/null 2>&1
ab eval "[...document.querySelectorAll('button')].find(b => b.textContent.includes('Confirmar y activar'))?.click()" >/dev/null 2>&1
ab wait --text "Paso 2 de 2" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: activada y muestra códigos de recuperación" || bad "UI: sin pantalla de códigos"
NC=$(ab eval "[...document.querySelectorAll('code')].filter(c => c.textContent.includes('-')).length" 2>/dev/null | tail -1 | tr -d '"')
[ "$NC" = "10" ] && ok "UI: 10 códigos de recuperación en el grid" || bad "UI: códigos=$NC"
ab screenshot "$QA/21-2fa-codigos.png" >/dev/null 2>&1
ab find role button click --name "Ya los guardé" >/dev/null 2>&1
# Tras cerrar el alta, la tarjeta recarga el estado: activada = «Te quedan…»
# (el historial también contiene la palabra "activada": no vale ese texto).
ab wait --text "Te quedan" --timeout 30000 >/dev/null 2>&1 \
  && ok "UI: tras el alta queda activada con contador" || bad "UI: alta no completada"

# ══ FASE C: rate limit de /2fa/verify (por IP y por cuenta) ══════════════════
L=$(curl -s -c "$JAR"-lc -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -H 'X-Forwarded-For: 3.3.3.10' \
  -d "{\"username\":\"$U\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}")
CHC=$(jq_get "$L" challenge)
BURST=""
for i in 1 2 3 4 5 6 7 8 9 10 11 12; do
  C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/2fa/verify" \
    -H 'Content-Type: application/json' -d "{\"challenge\":\"$CHC\",\"code\":\"000009\"}")
  BURST="$BURST $C"
done
echo "$BURST" | rg -q 429 && ok "fase C: ráfaga de códigos erróneos → 429 ($BURST)" \
  || bad "fase C: sin 429 en la ráfaga ($BURST)"

# ══ FASE D: STEP-UP — acciones sensibles que exigen el segundo factor ═══════
# Política de docs/2fa-acciones-sensibles.md: con 2FA activa, cambiar
# contraseña/correo, cerrar sesiones ajenas, borrar historial y las acciones
# staff (editar cuentas, revisar depósitos, cortar sesiones) piden código
# TOTP o de recuperación. Sin 2FA, todo pasa sin código.
# El tier usuario corre sobre user_up (2FA recién dada de alta): el estado de
# qa_2fa depende de las fases A-C y aquí no es fiable.
PWD2='Nv3!StepUp$Segura9'
USU="user_up"

cleanup_staff() {
  bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^"|"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
try {
  await c.connect();
  await c.query(`DELETE FROM "DepositTicket"`);
  await c.query(`DELETE FROM "CreditTransaction"`);
  await c.query(`DELETE FROM "CreditAccount"`);
  const us = ["user_up","ad_up","su_up","ad2_up"];
  await c.query(`DELETE FROM "Session" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [us]);
  await c.query(`DELETE FROM "ActivityLog" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [us]);
  await c.query(`DELETE FROM "RecoveryCode" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [us]);
  await c.query(`DELETE FROM "User" WHERE username = ANY($1)`, [us]);
  await c.end();
} catch (e) { console.log("cleanup_staff:", e.message); await c.end().catch(()=>{}); }
'
}
cleanup_staff   # pre-limpieza: restos de una corrida anterior muerta a mitad

# La recarga externa debe estar DISPONIBLE para las pruebas D6 (subir
# comprobante y pagar con step-up): qa-deposits deja la BD sin fila de config
# y el .env de QA no garantiza YAPE_PHONE — cada suite siembra lo que necesita
# (hallazgo de auditoría v6.5: la batería dejaba D6a en 403 «no disponible»).
node --env-file=.env -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.depositConfig.upsert({where:{id:"main"},update:{yapePhone:"951213845"},create:{id:"main",yapePhone:"951213845"}}).then(()=>console.log("cfg")).catch(e=>{console.error("seed depositConfig:",e.message);process.exit(1)}).finally(()=>p.$disconnect())' >/dev/null

# ── D0. user_up con 2FA propia ──────────────────────────────────────────────
JARU="$JAR.u"
curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$USU\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}" -c "$JARU"
SECU=$(jq_get "$(curl -s -X POST -b "$JARU" "$BASE/api/auth/2fa/setup")" secret)
TU=$(totp "$SECU")
EN2=$(curl -s -X POST -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/2fa/enable" -d "{\"code\":\"$TU\"}")
RCU=$(jq_get "$EN2" "recoveryCodes[0]")
LEFT2=$(jq_get "$(curl -s -b "$JARU" "$BASE/api/auth/2fa/status")" recoveryCodesLeft)
[ "$LEFT2" = "10" ] && ok "fase D: user_up con 2FA activa y 10 códigos" || bad "fase D enable: $EN2"

# ── D1. Cambiar contraseña: contraseña actual + segundo factor ──────────────
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/change-password" -d "{\"currentPassword\":\"$PWDQ\",\"newPassword\":\"$PWD2\"}")
[ "$C" = 403 ] && ok "D1a cambiar contraseña SIN código → 403" || bad "D1a: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/change-password" -d "{\"currentPassword\":\"$PWDQ\",\"newPassword\":\"$PWD2\",\"code\":\"000004\"}")
[ "$C" = 403 ] && ok "D1b código erróneo → 403" || bad "D1b: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/change-password" -d "{\"currentPassword\":\"$PWDQ\",\"newPassword\":\"$PWD2\",\"code\":\"$TU\"}")
[ "$C" = 200 ] && ok "D1c contraseña actual + TOTP → 200 (sesión viva)" || bad "D1c: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/change-password" -d "{\"currentPassword\":\"$PWD2\",\"newPassword\":\"$PWDQ\",\"code\":\"$RCU\"}")
[ "$C" = 200 ] && ok "D1d con CÓDIGO DE RECUPERACIÓN → 200 (y se gasta)" || bad "D1d: $C"
LEFT3=$(jq_get "$(curl -s -b "$JARU" "$BASE/api/auth/2fa/status")" recoveryCodesLeft)
[ "$LEFT3" = "9" ] && ok "D1e quedan 9 códigos (el de recuperación se gastó)" || bad "D1e: $LEFT3"

# ── D2. Cerrar sesiones ajenas / borrar historial / cambiar correo ───────────
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/sessions" -d '{"all":true}')
[ "$C" = 403 ] && ok "D2a cerrar las demás sesiones SIN código → 403" || bad "D2a: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/sessions" -d "{\"all\":true,\"code\":\"$TU\"}")
[ "$C" = 200 ] && ok "D2b con TOTP → 200 (mismo código reutilizado: sin anti-replay, decisión documentada)" || bad "D2b: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/activity" -d '{"all":true}')
[ "$C" = 403 ] && ok "D2c vaciar historial SIN código → 403" || bad "D2c: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/activity" -d "{\"all\":true,\"code\":\"$TU\"}")
[ "$C" = 200 ] && ok "D2d vaciar historial con TOTP → 200" || bad "D2d: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/profile" -d '{"email":"user-up@example.com"}')
[ "$C" = 403 ] && ok "D2e cambiar correo SIN código → 403" || bad "D2e: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/profile" -d "{\"email\":\"user-up@example.com\",\"code\":\"$TU\"}")
[ "$C" = 200 ] && ok "D2f cambiar correo con TOTP → 200" || bad "D2f: $C"

# ── D3. Tier STAFF: cuentas de prueba (admin con 2FA, owner, admin sin 2FA) ─
ADU="ad_up" SUU="su_up" AD2="ad2_up"
for v in "$ADU" "$SUU" "$AD2"; do
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$v\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}"
done
dbval "UPDATE \"User\" SET role='admin' WHERE username='$ADU'" >/dev/null
dbval "UPDATE \"User\" SET role='admin' WHERE username='$AD2'" >/dev/null
TIDU=$(dbval "SELECT id FROM \"User\" WHERE username='$SUU'")
JAR2="$JAR.a2"; JAR3="$JAR.a3"
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$ADU\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}" -c "$JAR2"
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$SUU\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}" -c "$JAR3"
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$AD2\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}" -c "$JAR.b2"

SETUP3=$(curl -s -X POST -b "$JAR2" "$BASE/api/auth/2fa/setup")
SEC3=$(jq_get "$SETUP3" secret)
T3=$(totp "$SEC3")
curl -s -o /dev/null -X POST -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/auth/2fa/enable" -d "{\"code\":\"$T3\"}"

# ── D4. Admin CON 2FA edita una cuenta ──────────────────────────────────────
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/users/$TIDU" -d '{"role":"support"}')
[ "$C" = 403 ] && ok "D4a admin con 2FA: cambiar rol SIN código → 403" || bad "D4a: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/users/$TIDU" -d "{\"role\":\"support\",\"code\":\"$T3\"}")
[ "$C" = 200 ] && ok "D4b con TOTP → 200" || bad "D4b: $C"
# El cambio de rol CIERRA las sesiones del afectado (diseño): su_up vuelve a
# entrar antes de subir el comprobante de D6.
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
  -d "{\"username\":\"$SUU\",\"password\":\"$PWDQ\",\"acepta_terminos\":true}" -c "$JAR3"

# ── D5. Owner con 2FA ajusta saldo (DINERO) ──────────────────────────────────
dbval "UPDATE \"User\" SET role='owner' WHERE username='$ADU'" >/dev/null
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/users/$TIDU" -d '{"balanceCents":-500}')
[ "$C" = 403 ] && ok "D5a saldo SIN código → 403" || bad "D5a: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/users/$TIDU" -d "{\"balanceCents\":300,\"code\":\"$T3\"}")
[ "$C" = 200 ] && ok "D5b saldo +S/ 3 con TOTP → 200" || bad "D5b: $C"
BAL=$(dbval "SELECT \"balanceCents\" FROM \"CreditAccount\" WHERE \"userId\"='$TIDU'")
[ "$BAL" = "300" ] && ok "D5c el saldo real quedó en 300" || bad "D5c: $BAL"

# ── D6. Owner con 2FA revisa un DEPÓSITO externo ─────────────────────────────
PNG2=/tmp/qa-2fa-dep.png
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "$PNG2"
DC=$(curl -s -o /tmp/qa2fa-dep.json -w '%{http_code}' -X POST "$BASE/api/credits/deposits" -b "$JAR3" \
  -F "image=@$PNG2" -F "description=fase D")
[ "$DC" = 201 ] && ok "D6a la víctima subió su comprobante" || bad "D6a (código $DC): $(head -c 120 /tmp/qa2fa-dep.json)"
DPT=$(dbval "SELECT id FROM \"DepositTicket\" WHERE \"userId\"='$TIDU' ORDER BY \"createdAt\" DESC LIMIT 1")
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/deposits/$DPT" -d '{"decision":"accept","amountCents":300}')
[ "$C" = 403 ] && ok "D6b aceptar depósito SIN código → 403" || bad "D6b: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/deposits/$DPT" -d "{\"decision\":\"accept\",\"amountCents\":300,\"code\":\"$T3\"}")
[ "$C" = 200 ] && ok "D6c aceptar con TOTP → 200" || bad "D6c: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/users/$TIDU/sessions" -d '{"all":true}')
[ "$C" = 403 ] && ok "D6d cortar sesiones de una cuenta SIN código → 403" || bad "D6d: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JAR2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/users/$TIDU/sessions" -d "{\"all\":true,\"code\":\"$T3\"}")
[ "$C" = 200 ] && ok "D6e cortar sesiones con TOTP → 200" || bad "D6e: $C"

# ── D7. Admin SIN 2FA: las mismas acciones pasan sin código (política actual:
#      el step-up se activa al activar el 2FA; el doc recomienda activarlo) ──
C=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH -b "$JAR.b2" -H 'Content-Type: application/json' \
  "$BASE/api/admin/users/$TIDU" -d '{"email":"sin2fa@example.com"}')
[ "$C" = 200 ] && ok "D7 admin SIN 2FA edita sin código → 200 (política actual)" || bad "D7: $C"

# ── D8. Logout de la sesión ACTUAL: sin código (salir no es tocar seguridad) ─
CUR=$(dbval "SELECT id FROM \"Session\" WHERE \"userId\"=(SELECT id FROM \"User\" WHERE username='$USU') LIMIT 1")
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JARU" -H 'Content-Type: application/json' \
  "$BASE/api/auth/sessions" -d "{\"sessionId\":\"$CUR\"}")
[ "$C" = 200 ] && ok "D8 cerrar la sesión PROPIA (logout) sin código → 200" || bad "D8: $C"

rm -f "$PNG2" /tmp/qa2fa-dep.json

# ── Limpieza ─────────────────────────────────────────────────────────────────
cleanup_user
cleanup_staff
ab close >/dev/null 2>&1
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
