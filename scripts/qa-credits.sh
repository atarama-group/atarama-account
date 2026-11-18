#!/usr/bin/env bash
# QA CRÉDITOS — la moneda interna del grupo (Mis créditos, en soles).
# Cubre: saldo e historial por usuario, recarga con enlace MercadoPago (y su
# camino de fallo con proveedor falso), confirmación del NETO con el simulador
# de QA (que pasa por el MISMO código idempotente del webhook/verificar),
# gasto atómico de las apps con atpa_ (402 sin fondos, replay sin doble cobro),
# los créditos que viajan en el id_token/userinfo OIDC, multi-app/multi-usuario
# y el cierre del simulador fuera de QA (lo ataca el pentest, sección CS).
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
CRW="cred$STAMP" VIC="vic$STAMP" US2="otro$STAMP"
NOC='Content-Type: application/json'
JTMP=/tmp/qa-credits.json

echo "== 0. Entorno: postgres + servidor standalone (CREDITS_SIM=1) =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0 CREDITS_SIM=1
# Higiene: sin proveedores en el .env del standalone (restos de qa-payments):
# el flujo de recarga debe probar su camino de FALLO con proveedor ausente.
node -e "const fs=require('fs');const p='.next/standalone/.env';let c='';try{c=fs.readFileSync(p,'utf8')}catch{};const out=c.split('\n').filter(l=>!/^(MERCADOPAGO_ACCESS_TOKEN|MP_ACCESS_TOKEN|MERCADO_PAGO_ACCESS_TOKEN|RESEND_API_KEY|BREVO_API_KEY)=/.test(l)).join('\n');if(out!==c)fs.writeFileSync(p,out)"
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo (simulador de QA activo)" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# Pre-limpieza: restos de ejecuciones anteriores (BD embebida de QA).
node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.creditTransaction.deleteMany({});await p.creditAccount.deleteMany({});await p.paymentAppKey.deleteMany({where:{name:{startsWith:'App Créditos QA'}}});await p.emailAppKey.deleteMany({where:{name:{startsWith:'App Créditos QA'}}});await p.oidcClient.deleteMany({where:{name:{startsWith:'App Créditos QA'}}});await p.mercadoPagoConfig.deleteMany({});})().finally(()=>p.\$disconnect())" \
  && ok "pre-limpieza" || bad "pre-limpieza falló"

HTTP() {
  local XFF="10.14.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  local OUT
  OUT=$(curl -sS -o "$JTMP" -w '%{http_code}' -H "X-Forwarded-For: $XFF" "$@" 2>/dev/null) || { R_CODE=999; return 0; }
  R_CODE=$OUT
}
JQ() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);console.log(j[process.argv[1]]??'')}catch{console.log('')}})" "$1" < "$JTMP"; }
JGET() { node -e "const j=require('/tmp/qa-credits.json');const ps=String(process.argv[1]).split('.');let v=j;for(const k of ps){v=v?.[k]}console.log(v??'')" "$1"; }

REG() {
  local XFF="10.13.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" \
    -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H "$NOC" -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }
USERID() { U="$1" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findUnique({where:{username:process.env.U},select:{id:true}}).then(u=>console.log(u?.id??"")).finally(()=>p.$disconnect())'; }

echo ""
echo "== 1. Saldo inicial y validación de recargas =="
HTTP "$BASE/api/credits"
assert_eq "1.0 créditos sin sesión → 401" "$R_CODE" "401"
VIC_COOKIE=$(REG "$VIC")
OW_COOKIE=$(REG "$CRW"); ROLE "$CRW" owner
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "1.1 saldo inicial → 200" "$R_CODE" "200"
assert_eq "1.1b saldo en cero" "$(JGET balanceCents)" "0"
HTTP -X POST "$BASE/api/credits/recharge" -H "$NOC" -d '{"amount":10}'
assert_eq "1.2 recarga sin sesión → 401" "$R_CODE" "401"
HTTP -X POST "$BASE/api/credits/recharge" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d '{"amount":0.5}'
assert_eq "1.3 recarga bajo el mínimo (S/ 0.5) → 400" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/recharge" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d '{"amount":19.999}'
assert_eq "1.4 recarga con 3 decimales → 400" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/recharge" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d '{"amount":5001}'
assert_eq "1.5 recarga sobre el techo → 400" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/recharge" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d '{"amount":10,"currency":"PEN"}'
assert_eq "1.6 campo extra en el cuerpo → 400 (estricto)" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/recharge" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d '{"amount":10}'
assert_eq "1.7 recarga válida con proveedor FALSO → 502" "$R_CODE" "502"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "1.8 el intento fallido NO abona saldo" "$(JGET balanceCents)" "0"
TX_FAILED=$(node -e "const j=require('/tmp/qa-credits.json');console.log((j.transactions||[]).find(t=>t.status==='failed')?.id??'')")
[ -n "$TX_FAILED" ] && ok "1.8b el fallo queda en el historial (transparente)" || bad "1.8b el intento fallido no aparece"

echo ""
echo "== 2. Confirmación del NETO (mismo código que webhook/verificar) =="
VIC_ID=$(USERID "$VIC")
SIM() { HTTP -X POST "$BASE/api/credits/simulate" -H "$NOC" -H "Cookie: $OW_COOKIE" -d "$1"; }
SIM "{\"userId\":\"$VIC_ID\",\"net\":9.85,\"externalReference\":\"sim-$STAMP-a\",\"mpPaymentId\":\"mp-$STAMP-a\"}"
assert_eq "2.1 MP aprueba neto S/ 9.85 (de una recarga de S/ 10)" "$R_CODE" "200"
assert_eq "2.1b saldo = NETO, no lo pedido" "$(JQ balance)" "9.85"
SIM "{\"userId\":\"$VIC_ID\",\"net\":9.85,\"externalReference\":\"sim-$STAMP-a\",\"mpPaymentId\":\"mp-$STAMP-b\"}"
assert_eq "2.2 MISMA referencia (reintento de MP) → already" "$(JQ already)" "true"
assert_eq "2.2b el saldo NO se abona dos veces" "$(JQ balance)" "9.85"
SIM "{\"userId\":\"$VIC_ID\",\"net\":5,\"externalReference\":\"sim-$STAMP-c\"}"
assert_eq "2.3 segunda recarga suma" "$(JQ balance)" "14.85"
HTTP -X POST "$BASE/api/payments/webhook" -H "$NOC" -d '{"type":"payment","data":{"id":"forjado-123"}}'
assert_eq "2.4 webhook FORJADO sin proveedor → 503 (MP reintenta luego)" "$R_CODE" "503"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "2.4b el saldo no cambió tras el webhook falso" "$(JGET balanceCents)" "1485"
# Con proveedor configurado (token falso): el webhook se PROCESA (200) pero el
# pago no se acredita porque la re-consulta a MP falla — jamás se cree del cuerpo.
HTTP -X PUT "$BASE/api/admin/payments" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d '{"provider":"mercadopago","values":{"accessToken":"APP_USR-1234567890123456-112233-abcdefabcdef0123"}}'
EVANTES=$(VIC_ID="$VIC_ID" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.activityLog.count({where:{userId:process.env.VIC_ID,type:"credit_recharge"}}).then(n=>console.log(n)).finally(()=>p.$disconnect())')
HTTP -X POST "$BASE/api/payments/webhook" -H "$NOC" -d '{"type":"payment","data":{"id":"forjado-456"}}'
assert_eq "2.4c webhook con proveedor → 200 procesado" "$R_CODE" "200"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "2.4d y el abono sigue en CERO (no se cree del cuerpo)" "$(JGET balanceCents)" "1485"
EVDESP=$(VIC_ID="$VIC_ID" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.activityLog.count({where:{userId:process.env.VIC_ID,type:"credit_recharge"}}).then(n=>console.log(n)).finally(()=>p.$disconnect())')
assert_eq "2.4e el webhook sin confirmación real de MP deja CERO eventos de recarga (v6.6: el abono solo se registra cuando MP de verdad confirma)" "$EVDESP" "$EVANTES"
HTTP -X DELETE "$BASE/api/admin/payments" -H "$NOC" -H "Cookie: $OW_COOKIE" -d '{"provider":"mercadopago"}'
HTTP -X POST "$BASE/api/payments/webhook" -H "$NOC" -d '{"type":"payment","data":{"id":""}}'
assert_eq "2.5 webhook sin id utilizable → 400" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/verify" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d "{\"transactionId\":\"$TX_FAILED\"}"
assert_eq "2.6 verificar una fila fallida → 409" "$R_CODE" "409"
HTTP -X POST "$BASE/api/credits/verify" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d '{"transactionId":"inventado123"}'
assert_eq "2.7 verificar recarga ajena/inexistente → 404" "$R_CODE" "404"

echo ""
echo "== 3. Apps: gasto de créditos con la clave atpa_ =="
HTTP -X POST "$BASE/api/admin/aplicaciones" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d '{"name":"App Créditos QA","redirectUris":["https://cred-qa.example/cb"]}'
PAYKEY=$(JQ paymentKey); EMAILKEY=$(JQ emailKey)
CLIENT_ID=$(JGET app.clientId); CLIENT_SECRET=$(JQ clientSecret)
[ -n "$PAYKEY" ] && ok "3.0 app registrada con clave de cobro" || bad "3.0 sin clave de cobro"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -d "{\"userId\":\"$VIC_ID\",\"amount\":1,\"description\":\"x\"}"
assert_eq "3.1 gasto sin clave → 401" "$R_CODE" "401"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $EMAILKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":1,\"description\":\"x\"}"
assert_eq "3.2 clave de EMAIL en el gasto de CRÉDITOS → 401" "$R_CODE" "401"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d '{"userId":"usuario-fantasma-xx","amount":1,"description":"x"}'
assert_eq "3.3 usuario inexistente → 404" "$R_CODE" "404"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":-5,\"description\":\"x\"}"
assert_eq "3.4 importe negativo → 400" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":1.999,\"description\":\"x\"}"
assert_eq "3.5 importe con 3 decimales → 400" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":1,\"description\":\"x\",\"app\":\"mía\"}"
assert_eq "3.6 campo extra → 400 (cuerpo estricto)" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":3.5,\"description\":\"100 monedas\",\"externalReference\":\"ord-$STAMP-1\"}"
assert_eq "3.7 gasto legítimo de S/ 3.50 → 200" "$R_CODE" "200"
assert_eq "3.7b saldo tras el gasto" "$(JQ balance)" "11.35"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":9,\"description\":\"reintento\",\"externalReference\":\"ord-$STAMP-1\"}"
assert_eq "3.8 REPLAY de la referencia → already:true" "$(JQ already)" "true"
assert_eq "3.8b el replay NO cobra de nuevo" "$(JQ balance)" "11.35"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":12,\"description\":\"más que el saldo\"}"
assert_eq "3.9 sin fondos → 402" "$R_CODE" "402"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "3.9b el saldo no se tocó con el 402" "$(JGET balanceCents)" "1135"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" -d "{\"userId\":\"$VIC_ID\",\"amount\":11.35,\"description\":\"gasto exacto\"}"
assert_eq "3.10 gasto EXACTO del saldo completo → 200" "$(JQ balance)" "0"
HTTP "$BASE/api/credits/balance?userId=$VIC_ID" -H "Authorization: Bearer $PAYKEY"
assert_eq "3.11 GET balance por API → 0" "$R_CODE" "200"

echo ""
echo "== 4. Los créditos VIAJAN por OIDC =="
PKCE_V=$(node -e "console.log(require('crypto').randomBytes(32).toString('base64url'))")
PKCE_C=$(node -e "console.log(require('crypto').createHash('sha256').update(process.argv[1]).digest('base64url'))" "$PKCE_V")
AUTH="$BASE/api/oidc/authorize?client_id=$CLIENT_ID&redirect_uri=https%3A%2F%2Fcred-qa.example%2Fcb&response_type=code&scope=openid&state=st&nonce=n1&code_challenge=$PKCE_C&code_challenge_method=S256"
HTTP "$AUTH" -H "Cookie: $VIC_COOKIE"
HTTP -X POST "$BASE/api/oidc/authorize" -H "$NOC" -H "Cookie: $VIC_COOKIE" \
  -d "{\"clientId\":\"$CLIENT_ID\",\"redirectUri\":\"https://cred-qa.example/cb\",\"scope\":\"openid\",\"state\":\"st\",\"nonce\":\"n1\",\"codeChallenge\":\"$PKCE_C\"}"
CODE=$(JQ redirect | sed 's/.*[?&]code=\([^&]*\).*/\1/')
BASIC=$(node -e "console.log(Buffer.from(process.argv[1]+':'+process.argv[2]).toString('base64'))" "$CLIENT_ID" "$CLIENT_SECRET")
HTTP -X POST "$BASE/api/oidc/token" -H "Authorization: Basic $BASIC" \
  --data-urlencode "grant_type=authorization_code" --data-urlencode "code=$CODE" \
  --data-urlencode "redirect_uri=https://cred-qa.example/cb" --data-urlencode "code_verifier=$PKCE_V"
assert_eq "4.1 canje OIDC → 200" "$R_CODE" "200"
IDTOK=$(JQ id_token); ACCESS=$(JQ access_token)
CREDITS_CLAIM=$(node -e "const p=JSON.parse(Buffer.from(process.argv[1].split('.')[1],'base64url').toString());console.log(p.credits??'')" "$IDTOK")
CREDITS_CENTS_CLAIM=$(node -e "const p=JSON.parse(Buffer.from(process.argv[1].split('.')[1],'base64url').toString());console.log(p.credits_cents??'')" "$IDTOK")
assert_eq "4.2 id_token trae credits" "$CREDITS_CLAIM" "0"
assert_eq "4.2b id_token trae credits_cents" "$CREDITS_CENTS_CLAIM" "0"
HTTP "$BASE/api/oidc/userinfo" -H "Authorization: Bearer $ACCESS"
assert_eq "4.3 userinfo trae credits_cents" "$(JQ credits_cents)" "0"
SIM "{\"userId\":\"$VIC_ID\",\"net\":20}"
HTTP "$BASE/api/credits/balance?userId=$VIC_ID" -H "Authorization: Bearer $PAYKEY"
assert_eq "4.4 tras recargar, la app VE el saldo por API" "$(JQ balance)" "20"

echo ""
echo "== 5. Multi-app y aislamiento por usuario =="
HTTP -X POST "$BASE/api/admin/aplicaciones" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d '{"name":"App Créditos QA 2","redirectUris":["https://cred2-qa.example/cb"]}'
PAYKEY2=$(JQ paymentKey)
[ -n "$PAYKEY2" ] && ok "5.0 segunda app registrada" || bad "5.0 sin clave de la segunda app"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY2" -d "{\"userId\":\"$VIC_ID\",\"amount\":7.25,\"description\":\"otra app del grupo\"}"
assert_eq "5.1 la segunda app también gasta → 200" "$R_CODE" "200"
assert_eq "5.1b saldo tras el gasto de la app 2" "$(JQ balance)" "12.75"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
APPS_DISTINTAS=$(node -e "const j=require('/tmp/qa-credits.json');console.log(new Set((j.transactions||[]).filter(t=>t.type==='spend').map(t=>t.sourceApp)).size)")
assert_eq "5.2 el historial muestra los gastos de AMBAS apps" "$APPS_DISTINTAS" "2"
US2_COOKIE=$(REG "$US2")
US2_ID=$(USERID "$US2")
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY2" -d "{\"userId\":\"$US2_ID\",\"amount\":1,\"description\":\"sin saldo\"}"
assert_eq "5.3 otro usuario SIN saldo → 402" "$R_CODE" "402"
HTTP "$BASE/api/credits" -H "Cookie: $US2_COOKIE"
assert_eq "5.4 el historial de US2 está vacío (aislamiento)" "$(node -e "const j=require('/tmp/qa-credits.json');console.log((j.transactions||[]).length)")" "0"

echo ""
echo "== 6. El simulador, cerrado por diseño =="
HTTP -X POST "$BASE/api/credits/simulate" -H "$NOC" -d '{"userId":"x","net":1}'
assert_eq "6.1 simulate sin sesión → 401" "$R_CODE" "401"
HTTP -X POST "$BASE/api/credits/simulate" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d "{\"userId\":\"$VIC_ID\",\"net\":1}"
assert_eq "6.2 simulate como usuario corriente → 403" "$R_CODE" "403"
SIM "{\"userId\":\"$VIC_ID\",\"net\":9.999}"
assert_eq "6.3 simulate con neto sucio → 400" "$R_CODE" "400"
# (el pentest, que arranca SIN CREDITS_SIM, ataca el caso extra: simulate → 404)

echo ""
echo "== 7. Auditoría v4: concurrencia — el dinero no puede correr en paralelo =="
# Drenaje previo: la carrera necesita un saldo EXACTO (las secciones 2-5
# dejaron al usuario con 12.75). Se gasta TODO el saldo y se verifica cero.
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
SALDO_PRE=$(JGET balanceCents)
if [ "$SALDO_PRE" != "0" ]; then
  DRAIN=$(node -e "console.log((Number(process.argv[1])/100).toFixed(2))" "$SALDO_PRE")
  HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" \
    -d "{\"userId\":\"$VIC_ID\",\"amount\":$DRAIN,\"description\":\"drenaje para la carrera\"}"
  assert_eq "7.0 drenaje previo del saldo ($DRAIN) → 200" "$R_CODE" "200"
  HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
  assert_eq "7.0b saldo exactamente cero antes de la carrera" "$(JGET balanceCents)" "0"
fi
SIM "{\"userId\":\"$VIC_ID\",\"net\":10,\"externalReference\":\"conc-$STAMP\"}"
assert_eq "7.1 saldo sembrado para la carrera: S/ 10" "$(JQ balance)" "10"
# 20 gastos de S/ 1 SIN referencia, EN PARALELO sobre saldo 10: la guardia
# atómica (balanceCents >= importe) debe dejar pasar EXACTAMENTE 10.
CONC=/tmp/qa-conc.txt; : > "$CONC"
CURL_PIDS=""
for i in $(seq 1 20); do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/api/credits/spend" -H "$NOC" \
    -H "Authorization: Bearer $PAYKEY" -H "X-Forwarded-For: 10.15.$i.$i" \
    -d "{\"userId\":\"$VIC_ID\",\"amount\":1,\"description\":\"paralelo $i\"}" >> "$CONC" &
  CURL_PIDS="$CURL_PIDS $!"
done
# Esperar SOLO los curls: un `wait` pelado esperaría también al servidor
# standalone (hijo de esta shell) y colgaría la suite para siempre.
for p in $CURL_PIDS; do wait "$p" 2>/dev/null || true; done
assert_eq "7.2 de 20 gastos en carrera pagan EXACTAMENTE 10" "$(grep -c '^200$' "$CONC")" "10"
assert_eq "7.3 los otros 10 → 402 (sin fondos, nunca saldo negativo)" "$(grep -c '^402$' "$CONC")" "10"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "7.4 saldo final EXACTO: 0" "$(JGET balanceCents)" "0"
GASTOS=$(node -e "const j=require('/tmp/qa-credits.json');console.log((j.transactions||[]).filter(t=>t.detail&&t.detail.startsWith('paralelo')).length)")
assert_eq "7.5 exactamente 10 filas de gasto 'paralelo' (ni una más)" "$GASTOS" "10"

# MISMA externalReference EN CARRERA: 10 compras de S/ 5 sobre saldo 50.
# Solo UNA compra es real; las 9 perdedoras de la carrera se reembolsan y
# responden already:true — el pedido se cobra UNA vez, pase lo que pase.
SIM "{\"userId\":\"$VIC_ID\",\"net\":50,\"externalReference\":\"conc2-$STAMP\"}"
CONC2=/tmp/qa-conc2.txt; : > "$CONC2"
CURL_PIDS2=""
for i in $(seq 1 10); do
  curl -s -o /dev/null -w '%{http_code}\n' -X POST "$BASE/api/credits/spend" -H "$NOC" \
    -H "Authorization: Bearer $PAYKEY" -H "X-Forwarded-For: 10.16.$i.$i" \
    -d "{\"userId\":\"$VIC_ID\",\"amount\":5,\"description\":\"mismo pedido\",\"externalReference\":\"ord-conc-$STAMP\"}" >> "$CONC2" &
  CURL_PIDS2="$CURL_PIDS2 $!"
done
for p in $CURL_PIDS2; do wait "$p" 2>/dev/null || true; done
assert_eq "7.6 las 10 peticiones en carrera responden 200 (idempotencia, no error)" "$(grep -c '^200$' "$CONC2")" "10"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "7.7 saldo tras UNA compra de S/ 5 sobre 50: S/ 45" "$(JGET balanceCents)" "4500"
UNICOS=$(node -e "const j=require('/tmp/qa-credits.json');console.log(new Set((j.transactions||[]).filter(t=>t.detail==='mismo pedido').map(t=>t.id)).size)")
assert_eq "7.8 UNA sola fila de gasto para el pedido repetido" "$UNICOS" "1"
# (capturado AHORA: $JTMP aún contiene los créditos de VIC)
TX_GASTO=$(node -e "const j=require('/tmp/qa-credits.json');console.log((j.transactions||[]).find(t=>t.type==='spend')?.id??'')")

# Replay de la referencia de OTRO usuario (secuencial): jamás debe responder
# ok:true — hallazgo H1 de la auditoría v4 (antes la carrera P2002 podía
# responder ok:true con el transactionId de la fila ajena: venta gratuita).
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" \
  -d "{\"userId\":\"$US2_ID\",\"amount\":5,\"description\":\"replay ajeno\",\"externalReference\":\"ord-conc-$STAMP\"}"
assert_eq "7.9 replay con la referencia de otro usuario → 409" "$R_CODE" "409"
HTTP "$BASE/api/credits" -H "Cookie: $US2_COOKIE"
assert_eq "7.9b el saldo del usuario ajeno no se tocó" "$(JGET balanceCents)" "0"

# Verificar una fila de GASTO como si fuera recarga (cross-tipo).
HTTP -X POST "$BASE/api/credits/verify" -H "$NOC" -H "Cookie: $VIC_COOKIE" -d "{\"transactionId\":\"$TX_GASTO\"}"
assert_eq "7.10 verificar una fila de GASTO → 404 (solo recargas)" "$R_CODE" "404"

echo ""
echo "== 8. Auditoría v5: política de NO-REEMBOLSO (el dinero vuelve, los créditos también) =="
# Drenaje previo (tras la sección 7 el saldo es 45.00).
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
SALDO_PRE8=$(JGET balanceCents)
if [ "$SALDO_PRE8" != "0" ]; then
  DRAIN8=$(node -e "console.log((Number(process.argv[1])/100).toFixed(2))" "$SALDO_PRE8")
  HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" \
    -d "{\"userId\":\"$VIC_ID\",\"amount\":$DRAIN8,\"description\":\"drenaje sección 8\"}"
  assert_eq "8.0 drenaje previo ($DRAIN8) → 200" "$R_CODE" "200"
fi
# Escenario: VIC recarga con neto S/ 10 (el simulador acredita el neto que se
# le pasa), gasta S/ 2, y DESPUÉS el dinero vuelve a MercadoPago
# (disputa/contracargo). Los créditos acreditados se revierten completos: el
# saldo queda NEGATIVO y bloquea los gastos.
SIM "{\"userId\":\"$VIC_ID\",\"net\":10,\"externalReference\":\"noref-$STAMP\"}"
assert_eq "8.1 recarga con neto S/ 10 acreditado" "$(JQ balance)" "10"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" \
  -d "{\"userId\":\"$VIC_ID\",\"amount\":2,\"description\":\"compra antes de la disputa\"}"
assert_eq "8.2 gasto de S/ 2 tras la recarga → 200" "$R_CODE" "200"
SIM "{\"userId\":\"$VIC_ID\",\"action\":\"refund\",\"externalReference\":\"noref-$STAMP\"}"
assert_eq "8.3 MP informa refunded → reversión automática (clawed_back)" "$(JQ action)" "clawed_back"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "8.4 saldo exactamente −2.00 (los 9.85 revierten; el gasto hecho se queda)" "$(JGET balanceCents)" "-200"
REVERS=$(node -e "const j=require('/tmp/qa-credits.json');const r=(j.transactions||[]).find(t=>t.type==='refund');console.log(r?(r.amountCents===-1000&&r.status==='confirmed'?'fila -10.00 confirmada':'fila mal'):'SIN fila')")
assert_eq "8.5 el libro tiene la fila type=refund de −10.00" "$REVERS" "fila -10.00 confirmada"
REFEV=$(VIC_ID="$VIC_ID" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.activityLog.findFirst({where:{userId:process.env.VIC_ID,type:"credit_refund"}}).then(e=>console.log(e&&e.detail.includes("no-reembolso")?"evento":"NADA")).finally(()=>p.$disconnect())')
assert_eq "8.5b el historial registra la reversión (credit_refund, v6.6: tipo declarado)" "$REFEV" "evento"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" \
  -d "{\"userId\":\"$VIC_ID\",\"amount\":1,\"description\":\"gasto con saldo negativo\"}"
assert_eq "8.6 gasto con saldo negativo → 402 (bloqueado)" "$R_CODE" "402"
SIM "{\"userId\":\"$VIC_ID\",\"action\":\"refund\",\"externalReference\":\"noref-$STAMP\"}"
assert_eq "8.7 el mismo reembolso dos veces → already (idempotente)" "$(JQ action)" "already"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "8.8 el saldo sigue −2.00 (una sola reversión)" "$(JGET balanceCents)" "-200"
# Recuperación: recarga de nuevo y el saldo vuelve a positivo; el gasto se reactiva.
SIM "{\"userId\":\"$VIC_ID\",\"net\":10,\"externalReference\":\"noref2-$STAMP\"}"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "8.9 recarga tras la reversión: −2.00 + 10.00 = 8.00" "$(JGET balanceCents)" "800"
HTTP -X POST "$BASE/api/credits/spend" -H "$NOC" -H "Authorization: Bearer $PAYKEY" \
  -d "{\"userId\":\"$VIC_ID\",\"amount\":1,\"description\":\"gasto tras recuperar\"}"
assert_eq "8.10 el gasto vuelve a funcionar → 200" "$R_CODE" "200"
# Reversión de una recarga que NO existe para ese usuario → 404 (y el saldo quieto).
SIM "{\"userId\":\"$VIC_ID\",\"action\":\"refund\",\"externalReference\":\"inexistente-$STAMP\"}"
assert_eq "8.11 reversión de una recarga inexistente → 404" "$R_CODE" "404"
HTTP "$BASE/api/credits" -H "Cookie: $VIC_COOKIE"
assert_eq "8.12 el saldo no se movió (7.00)" "$(JGET balanceCents)" "700"
# Cuerpo estricto del modo refund.
HTTP -X POST "$BASE/api/credits/simulate" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d "{\"userId\":\"$VIC_ID\",\"action\":\"refund\",\"externalReference\":\"noref-$STAMP\",\"net\":5}"
assert_eq "8.13 reversión con neto → 400" "$R_CODE" "400"
HTTP -X POST "$BASE/api/credits/simulate" -H "$NOC" -H "Cookie: $OW_COOKIE" \
  -d "{\"userId\":\"$VIC_ID\",\"action\":\"refund\"}"
assert_eq "8.14 reversión sin external_reference → 400" "$R_CODE" "400"

# ── Limpieza ─────────────────────────────────────────────────────────────────
A="$CRW" B="$VIC" C="$US2" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.creditTransaction.deleteMany({});await p.creditAccount.deleteMany({});await p.user.deleteMany({where:{username:{in:[process.env.A,process.env.B,process.env.C]}}});console.log('limpio')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1 \
  && ok "limpieza: usuarios y libro de créditos" || bad "limpieza falló"

echo ""
if [ "$FAILED" -eq 0 ]; then
  echo "════════ CRÉDITOS TODO-BIEN ════════"
else
  echo "════════ CRÉDITOS: $FAILED fallos ════════"
fi
exit $FAILED
