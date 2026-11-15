#!/usr/bin/env bash
# QA PAGOS — el sistema de cobros (MercadoPago centralizado) de punta a punta.
# Espejo de qa-email-send.sh: registro de app (clave atpa_ UNA vez), auth del
# endpoint /api/payments, cuerpo estricto, límites por clave, configuración
# owner (cifrada, enmascarada), detección del ENTORNO (.env) para email y
# pagos, y revocación en cascada con la app. Sin credenciales reales de
# MercadoPago: los llamados al proveedor terminan en error del proveedor
# (502), que ES la prueba de que la petición llegó hasta él con el token correcto.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
OWNER="qaown$STAMP"
PAYAPP="App Pagos $STAMP"
JTMP=/tmp/qa-payments.json
NOC='Content-Type: application/json'

echo "== 0. Postgres + servidor standalone =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# Pre-limpieza: restos de ejecuciones anteriores (BD embebida de QA).
node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.paymentAppKey.deleteMany({});await p.mercadoPagoConfig.deleteMany({});await p.emailAppKey.deleteMany({where:{name:{startsWith:'App Pagos'}}});await p.oidcClient.deleteMany({where:{name:{startsWith:'App Pagos'}}});})().finally(()=>p.\$disconnect())" \
  && ok "pre-limpieza" || bad "pre-limpieza falló"

# Higiene del entorno (auditoría v3): si una ejecución anterior murió a media
# sección de fallback, el standalone/.env queda contaminado con tokens de
# prueba y los tests de 503/502 se vuelven no deterministas. Se limpian.
node -e "const fs=require('fs');const p='.next/standalone/.env';let c='';try{c=fs.readFileSync(p,'utf8')}catch{};const out=c.split('\n').filter(l=>!/^(MERCADOPAGO_ACCESS_TOKEN|MP_ACCESS_TOKEN|MERCADO_PAGO_ACCESS_TOKEN|RESEND_API_KEY|BREVO_API_KEY)=/.test(l)).join('\n');if(out!==c)fs.writeFileSync(p,out)" \
  && ok ".env del standalone sin restos de proveedores" || bad "higiene del .env falló"

HTTP() {
  local XFF="10.12.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  local OUT
  OUT=$(curl -sS -D /tmp/qa-payments-hdr -o "$JTMP" -w '%{http_code}' \
    -H "X-Forwarded-For: $XFF" "$@" 2>/dev/null) || { R_CODE=999; return 0; }
  R_CODE=$OUT
}
JQ() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);console.log(j[process.argv[1]]??'')}catch{console.log('')}})" "$1" < "$JTMP"; }
JGET() { node -e "const j=require('/tmp/qa-payments.json');const ps=String(process.argv[1]).split('.');let v=j;for(const k of ps){v=v?.[k]}console.log(v??'')" "$1"; }

REG() {
  local XFF="10.11.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" \
    -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H "$NOC" -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }
# Reinicio con línea extra de entorno en el .env del standalone (fallback .env).
RESTART_WITH_ENV() {
  pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
  node -e "const fs=require('fs');const p='.next/standalone/.env';let c='';try{c=fs.readFileSync(p,'utf8')}catch{};c=c.split('\n').filter(l=>!/^(${1})=/.test(l)).join('\n');if('${2}'!=='')c+='\n${1}=${2}\n';fs.writeFileSync(p,c)"
  setsid nohup bun .next/standalone/server.js >> server.log 2>&1 &
  for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && break; sleep 1; done
}

# ── 1. Registro de app: clave de cobro junto a la de email ──────────────────
echo ""
echo "== 1. Registro: la app nace con SU clave de cobro (atpa_) =="
OW_COOKIE=$(REG "$OWNER"); ROLE "$OWNER" owner
HTTP -X POST "$BASE/api/admin/aplicaciones" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d "{\"name\":\"$PAYAPP\",\"redirectUris\":[\"https://pagos-qa.example/cb\"]}"
PAYKEY=$(JQ paymentKey); EMAILKEY=$(JQ emailKey); APP_ID=$(JGET app.id)
[ -n "$PAYKEY" ] && ok "alta devuelve paymentKey (UNA vez): ${PAYKEY:0:13}…" || { bad "alta SIN paymentKey"; cat "$JTMP"; }
[ -n "$EMAILKEY" ] && ok "alta sigue devolviendo emailKey" || bad "alta SIN emailKey"
HTTP "$BASE/api/admin/aplicaciones" -H "Cookie: $OW_COOKIE"
grep -q "$PAYKEY" "$JTMP" && bad "el GET de apps filtra la clave de cobro cruda" || ok "GET apps sin clave de cobro cruda"
grep -q "${PAYKEY:0:13}" "$JTMP" && ok "GET apps muestra el prefijo atpa_ de la clave" || bad "GET apps sin prefijo de la clave de cobro"

# ── 2. Autenticación: 401 idéntico en todos los fallos ──────────────────────
echo ""
echo "== 2. /api/payments: la clave manda (401 uniformes) =="
PAY_BODY='{"amount":10,"description":"Prueba de cobro"}'
HTTP -X POST "$BASE/api/payments" -H "$NOC" -d "$PAY_BODY"
assert_eq "sin clave → 401" "$R_CODE" "401"
HTTP -X POST "$BASE/api/payments" -H "$NOC" -H "Authorization: Bearer atpa_inventada1234567890abcdef" -d "$PAY_BODY"
assert_eq "clave inventada → 401" "$R_CODE" "401"
HTTP -X POST "$BASE/api/payments" -H "$NOC" -H "Authorization: Bearer $EMAILKEY" -d "$PAY_BODY"
assert_eq "clave de EMAIL en pagos → 401 (espacios separados)" "$R_CODE" "401"
HTTP -X POST "$BASE/api/email/send" -H "$NOC" -H "Authorization: Bearer $PAYKEY" \
  -d '{"to":"x@y.zz","subject":"t","text":"t"}'
assert_eq "clave de COBRO en email → 401 (espacios separados)" "$R_CODE" "401"

# ── 3. Cuerpo estricto ───────────────────────────────────────────────────────
echo ""
echo "== 3. Cuerpo estricto (zod strictObject) =="
PB() { HTTP -X POST "$BASE/api/payments" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "$1"; }
PB '{"amount":0.1,"description":"x"}'
assert_eq "importe < 0.50 → 400" "$R_CODE" "400"
PB '{"amount":49.999,"description":"x"}'
assert_eq "importe con 3 decimales → 400" "$R_CODE" "400"
PB '{"amount":19.99,"description":"x"}'
assert_eq "importe válido 19.99 NO rechazado (bug coma flotante v3) → 503" "$R_CODE" "503"
PB '{"amount":2.99,"description":"x"}'
assert_eq "importe válido 2.99 NO rechazado → 503" "$R_CODE" "503"
PB '{"amount":"50","description":"x"}'
assert_eq "importe como texto → 400" "$R_CODE" "400"
PB '{"amount":50,"description":"   "}'
assert_eq "descripción vacía → 400" "$R_CODE" "400"
PB '{"amount":50,"description":"x","from":"falso"}'
assert_eq "campo desconocido (from) → 400" "$R_CODE" "400"
PB '{"amount":50,"description":"x","backUrls":{"success":"http://inseguro.com"}}'
assert_eq "backUrl sin https → 400" "$R_CODE" "400"
PB '{"amount":50,"description":"x","payerEmail":"no-es-correo"}'
assert_eq "correo del pagador inválido → 400" "$R_CODE" "400"
PB '{"amount":100001,"description":"x"}'
assert_eq "importe > 100000 → 400" "$R_CODE" "400"

# Sin proveedor configurado: el error honesto es 503.
echo ""
echo "== 4. Sin configuración: error honesto =="
PB '{"amount":10,"description":"Prueba de cobro"}'
assert_eq "sin token en BD ni entorno → 503" "$R_CODE" "503"
grep -q "no está configurado" "$JTMP" && ok "mensaje claro de sin configurar" || bad "mensaje inesperado: $(cat "$JTMP")"

# ── 5. Configuración owner (cifrada y enmascarada) ──────────────────────────
echo ""
echo "== 5. Admin · Pagos: configuración cifrada y roles =="
ADM="qaadm$STAMP"; ADM_COOKIE=$(REG "$ADM"); ROLE "$ADM" admin
SUP="qasup$STAMP"; SUP_COOKIE=$(REG "$SUP"); ROLE "$SUP" support
USR="qausr$STAMP"; USR_COOKIE=$(REG "$USR")
HTTP "$BASE/api/admin/payments" -H "Cookie: $USR_COOKIE"
assert_eq "usuario corriente → 403" "$R_CODE" "403"
HTTP "$BASE/api/admin/payments" -H "Cookie: $SUP_COOKIE"
assert_eq "soporte → 403" "$R_CODE" "403"
HTTP "$BASE/api/admin/payments" -H "Cookie: $ADM_COOKIE"
assert_eq "admin → 200 (consulta)" "$R_CODE" "200"
HTTP -X PUT "$BASE/api/admin/payments" -H "$NOC" -H "Cookie: $ADM_COOKIE" \
  -d '{"provider":"mercadopago","values":{"accessToken":"APP_USR-1111111111111111-111111-aaaaaaaaaaaaaaaa"}}'
assert_eq "admin ESCRIBIR → 403 (solo owner)" "$R_CODE" "403"
TOKEN="APP_USR-1234567890123456-112233-abcdefabcdef0123"
HTTP -X PUT "$BASE/api/admin/payments" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d "{\"provider\":\"mercadopago\",\"values\":{\"accessToken\":\"$TOKEN\"}}"
assert_eq "owner guarda token válido → 200" "$R_CODE" "200"
HTTP "$BASE/api/admin/payments" -H "Cookie: $OW_COOKIE"
grep -q "$TOKEN" "$JTMP" && bad "el GET devuelve el token CRUDO" || ok "GET con token enmascarado (nunca crudo)"
grep -q '"active":true' "$JTMP" && ok "guardar por primera vez lo deja activo" || bad "configuración guardada no quedó activa"
HTTP -X PUT "$BASE/api/admin/payments" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d '{"provider":"mercadopago","values":{"accessToken":""}}'
assert_eq "PUT con token vacío conserva el guardado → 200" "$R_CODE" "200"
HTTP -X POST "$BASE/api/admin/payments/test" -H "$NOC" -H "Cookie: $ADM_COOKIE" \
  -d '{"amount":1,"description":"prueba"}'
assert_eq "prueba manual como admin → 403" "$R_CODE" "403"

# Con token (de mentira) guardado: la petición llega A MercadoPago y el
# proveedor responde 401 — eso prueba el cableado completo BD→proveedor.
PB '{"amount":10,"description":"Prueba de cobro"}'
assert_eq "con token falso en BD → 502 (el proveedor respondió)" "$R_CODE" "502"
grep -qE "MercadoPago respondió 40[13]|Fallo de red" "$JTMP" \
  && ok "error truncado del proveedor, sin secretos" || bad "error inesperado: $(cat "$JTMP")"

HTTP -X DELETE "$BASE/api/admin/payments" -H "$NOC" -H "Cookie: $OW_COOKIE" -d '{"provider":"mercadopago"}'
assert_eq "owner borra la configuración → 200" "$R_CODE" "200"
HTTP -X DELETE "$BASE/api/admin/payments" -H "$NOC" -H "Cookie: $OW_COOKIE" -d '{"provider":"mercadopago"}'
assert_eq "borrar de nuevo → 404" "$R_CODE" "404"

# ── 6. Límite por clave ─────────────────────────────────────────────────────
echo ""
echo "== 6. Límite por clave: 20/min =="
LAST=""
for i in $(seq 1 21); do
  LAST=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/payments" -H "$NOC" \
    -H "X-Forwarded-For: 10.12.77.$i" -H "Authorization: Bearer $PAYKEY" \
    -d '{"amount":5,"description":"ráfaga"}')
done
assert_eq "la 21ª petición en el minuto → 429" "$LAST" "429"
RA=$(curl -s -D - -o /dev/null -X POST "$BASE/api/payments" -H "$NOC" -H "X-Forwarded-For: 10.12.77.99" \
  -H "Authorization: Bearer $PAYKEY" -d '{"amount":5,"description":"x"}' | grep -i '^retry-after' | tr -dc '0-9')
[ -n "$RA" ] && ok "Retry-After presente ($RA s)" || bad "sin Retry-After"

# ── 7. Fallback al ENTORNO (.env): pagos y correo ───────────────────────────
echo ""
echo "== 7. El .env también sirve: MERCADOPAGO_ACCESS_TOKEN y RESEND_API_KEY =="
RESTART_WITH_ENV "MERCADOPAGO_ACCESS_TOKEN" "APP_USR-9999999999999999-999999-aaaaaaaaaaaaaaaa"
HTTP "$BASE/api/admin/payments" -H "Cookie: $OW_COOKIE"
grep -q '"envConfigured":true' "$JTMP" && ok "GET detecta el token del entorno" || bad "GET NO detecta el entorno"
grep -q "APP_USR-9999999999999999" "$JTMP" && bad "el envSummary filtra el token del entorno" || ok "resumen del entorno enmascarado"
PB '{"amount":10,"description":"Prueba de cobro"}'
assert_eq "cobro con token del ENTORNO (sin BD) → 502 del proveedor" "$R_CODE" "502"
grep -qE "MercadoPago respondió 40[13]|Fallo de red" "$JTMP" \
  && ok "la petición salió con el token del .env" || bad "el fallback del entorno no llegó al proveedor"
# Correo: mismo mecanismo con RESEND_API_KEY.
RESTART_WITH_ENV "RESEND_API_KEY" "re_fakecheck123456"
curl -s -o /dev/null -X POST "$BASE/api/email/send" -H "$NOC" -H "Authorization: Bearer $EMAILKEY" \
  -d '{"to":"alguien@example.com","subject":"prueba","text":"hola"}'
EC=$(curl -s -o "$JTMP" -w '%{http_code}' -X POST "$BASE/api/email/send" -H "$NOC" -H "Authorization: Bearer $EMAILKEY" \
  -H "X-Forwarded-For: 10.12.78.5" \
  -d '{"to":"alguien@example.com","subject":"prueba","text":"hola"}')
assert_eq "correo con credenciales del ENTORNO → 502 del proveedor" "$EC" "502"
grep -qE "Resend respondió 401|Fallo de red" "$JTMP" \
  && ok "el envío salió con la RESEND_API_KEY del .env" || bad "fallback de email no llegó al proveedor: $(cat "$JTMP")"
# Restaurar: sin líneas de proveedores en el .env del standalone.
RESTART_WITH_ENV "MERCADOPAGO_ACCESS_TOKEN|RESEND_API_KEY" ""
HTTP "$BASE/api/admin/payments" -H "Cookie: $OW_COOKIE"
grep -q '"envConfigured":false' "$JTMP" && ok "entorno restaurado (envConfigured:false)" || bad "el entorno sigue contaminado"

# ── 8. Revocación en cascada: la app muere, sus DOS claves mueren ───────────
echo ""
echo "== 8. Revocar la app mata la clave de cobro (y la de email) =="
HTTP -X DELETE "$BASE/api/admin/aplicaciones" -H "$NOC" -H "Cookie: $OW_COOKIE" -d "{\"id\":\"$APP_ID\"}"
assert_eq "revocar app → 200" "$R_CODE" "200"
HTTP -X POST "$BASE/api/payments" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "$PAY_BODY"
assert_eq "clave de cobro tras revocar → 401" "$R_CODE" "401"
HTTP -X POST "$BASE/api/email/send" -H "$NOC" -H "Authorization: Bearer $EMAILKEY" \
  -H "X-Forwarded-For: 10.12.79.1" -d '{"to":"x@y.zz","subject":"t","text":"t"}'
assert_eq "clave de email tras revocar → 401" "$R_CODE" "401"

# ── Limpieza de cuentas ─────────────────────────────────────────────────────
O="$OWNER" A="$ADM" S="$SUP" U="$USR" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.user.deleteMany({where:{username:{in:[process.env.O,process.env.A,process.env.S,process.env.U]}}});})().finally(()=>p.\$disconnect())" >/dev/null 2>&1 \
  && ok "cuentas de prueba eliminadas" || bad "limpieza falló"

echo ""
if [ "$FAILED" -eq 0 ]; then
  echo "════════ PAGOS TODO-BIEN ════════"
else
  echo "════════ PAGOS: $FAILED fallos ════════"
fi
exit $FAILED
