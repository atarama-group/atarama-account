#!/usr/bin/env bash
# QA DEPÓSITOS EXTERNOS — la recarga por Yape/Plin con comprobante en bytea.
# Flujo completo: el usuario sube la foto → queda «En revisión» → owner/admin
# la ve SOLO staff, acredita el monto verificado (por el LIBRO, idempotente)
# o rechaza → el usuario ve el estado en su panel. Más: magic bytes, cap de
# 5 MB, cap de cola (3 pendientes), validación de la revisión y el apagado
# por .env (sin YAPE_PHONE la función entera se desactiva).
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
DEP="dep$STAMP" ADM="adm$STAMP" SUP="sup$STAMP"
NOC='Content-Type: application/json'
JTMP=/tmp/qa-deposits.json
PNG=/tmp/qa-dep.png TXT=/tmp/qa-dep.txt BIG=/tmp/qa-dep-big.png

echo "== 0. Entorno: postgres + servidor standalone con YAPE_PHONE =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
# Auto-reparación del esquema: si el sandbox recicló la BD embebida, puede
# faltar DepositTicket — el push es aditivo e idempotente.
bunx prisma db push --skip-generate >/dev/null 2>&1 || true
pkill -f "standalone/server.js" 2>/dev/null
# Espera a que el viejo SUELTE el :3000 (un sleep de 1 s no basta: el nuevo
# arrancaría, chocaría con el puerto y seguiría respondiendo el viejo).
for i in $(seq 1 30); do pgrep -f "standalone/server.js" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
export YAPE_PHONE=951213845
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo (YAPE_PHONE=951213845)" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# Pre-limpieza: solo la BD embebida de QA (127.0.0.1:5433).
DEP="$DEP" ADM="$ADM" SUP="$SUP" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.depositTicket.deleteMany({});await p.creditTransaction.deleteMany({});await p.creditAccount.deleteMany({});await p.depositConfig.deleteMany({}).catch(()=>{});await p.user.deleteMany({where:{username:{in:[process.env.DEP,process.env.ADM,process.env.SUP]}}});console.log('ok')})().finally(()=>p.\$disconnect())" \
  && ok "pre-limpieza de restos anteriores" || bad "pre-limpieza falló"

HTTP() {
  local XFF="10.9.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  local OUT
  OUT=$(curl -sS -o "$JTMP" -w '%{http_code}' -H "X-Forwarded-For: $XFF" "$@" 2>/dev/null) || { R_CODE=999; return 0; }
  R_CODE=$OUT
}
JQ() { node -e "let d='';process.stdin.on('data',c=>d+=c).on('end',()=>{try{const j=JSON.parse(d);console.log(j[process.argv[1]]??'')}catch{console.log('')}})" "$1" < "$JTMP"; }
JN() { node -e "const j=require(process.argv[1]);console.log(eval('j.'+process.argv[2])??'')" "$JTMP" "$1"; }
# JSONN: contra un archivo arbitrario (para la foto descargada no aplica).
REG() {
  local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" \
    -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H "$NOC" -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }
uidof() { U="$1" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.U}});console.log(u?u.id:'')})().finally(()=>p.\$disconnect())"; }

# UP imagen descripción cookie → código HTTP, cuerpo en $JTMP (multipart).
UP() {
  local XFF="10.11.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -X POST "$BASE/api/credits/deposits" -H "X-Forwarded-For: $XFF" \
    -H "Cookie: $3" -F "image=@$1" -F "description=$2" -o "$JTMP" -w '%{http_code}'
}

# Fixtures: un PNG real de 1x1, un NO-imagen y un "PNG" de 5.2 MB.
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > "$PNG"
printf 'esto no es una imagen, es texto pegado con ext png' > "$TXT"
node -e "require('fs').writeFileSync(process.argv[1], Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47,0x0d,0x0a,0x1a,0x0a]), Buffer.alloc(5200000)]))" "$BIG"

DEP_COOKIE=$(REG "$DEP"); ADM_COOKIE=$(REG "$ADM"); ROLE "$ADM" admin
SUP_COOKIE=$(REG "$SUP"); ROLE "$SUP" support
[ -n "$DEP_COOKIE" ] && [ -n "$ADM_COOKIE" ] && ok "cuentas de prueba listas" || { bad "registro de cuentas"; exit 1; }

# ══ 1. Config desde el .env ══════════════════════════════════════════════════
HTTP "$BASE/api/credits/deposits" -H "Cookie: $DEP_COOKIE"
assert_eq "1.1 config visible para el usuario" "$(JQ enabled)/$(JQ phone)" "true/951213845"
HTTP "$BASE/api/credits/deposits" -b ""
assert_eq "1.2 config SIN sesión → 401" "$R_CODE" "401"

# ══ 2. Subida y estado inicial ═══════════════════════════════════════════════
C=$(UP "$PNG" "envié S/ 15 por Yape a las 3pm" "$DEP_COOKIE")
assert_eq "2.1 subida de comprobante válido → 201" "$C" "201"
assert_eq "2.2 nace pendiente en la respuesta" "$(JN 'deposit.status')" "pending"
HTTP "$BASE/api/credits/deposits" -H "Cookie: $DEP_COOKIE"
assert_eq "2.3 mi lista muestra pending" "$(JN 'deposits[0].status')" "pending"
assert_eq "2.4 la lista NO re-expone la imagen" "$(node -e "const j=require(process.argv[1]);console.log(j.deposits[0].image===undefined?'sin bytes':'FUGA')" "$JTMP")" "sin bytes"

# ══ 3. Validación de la subida ═══════════════════════════════════════════════
C=$(UP "$TXT" "no es imagen" "$DEP_COOKIE")
assert_eq "3.1 NO-imagen con ext png → 400 (magic bytes)" "$C" "400"
C=$(UP "$BIG" "demasiado grande" "$DEP_COOKIE")
assert_eq "3.2 foto de 5.2 MB → 400" "$C" "400"
C=$(curl -s -X POST "$BASE/api/credits/deposits" -H "X-Forwarded-For: 10.11.5.5" \
  -H "Cookie: $DEP_COOKIE" -F "description=solo texto" -o "$JTMP" -w '%{http_code}')
assert_eq "3.3 sin archivo → 400" "$C" "400"

# ══ 4. Cap de cola: máximo 3 pendientes por usuario ══════════════════════════
UP "$PNG" "segundo" "$DEP_COOKIE" > /dev/null
UP "$PNG" "tercero" "$DEP_COOKIE" > /dev/null
C=$(UP "$PNG" "cuarto — debe rebotar" "$DEP_COOKIE")
assert_eq "4.1 cuarto pendiente → 429" "$C" "429"

# ══ 5. Quién revisa: SOLO owner y admin ══════════════════════════════════════
HTTP "$BASE/api/admin/deposits" -H "Cookie: $DEP_COOKIE"
assert_eq "5.1 el usuario NO ve la cola admin → 403" "$R_CODE" "403"
HTTP "$BASE/api/admin/deposits" -H "Cookie: $SUP_COOKIE"
assert_eq "5.2 soporte NO revisa → 403" "$R_CODE" "403"
HTTP "$BASE/api/admin/deposits" -H "Cookie: $ADM_COOKIE"
assert_eq "5.3 admin ve la cola → 200" "$R_CODE" "200"
PN=$(JN 'counts.pending')
assert_eq "5.4 tres pendientes en la cola" "$PN" "3"

# ══ 6. La foto: solo staff, bytes reales ═════════════════════════════════════
TID1=$(JN 'pending[0].id'); TID2=$(JN 'pending[1].id'); TID3=$(JN 'pending[2].id')
curl -s -o /tmp/qa-dep-dl.bin -H "Cookie: $ADM_COOKIE" "$BASE/api/admin/deposits/$TID1/image"
MAGIC=$(od -An -tx1 -N4 /tmp/qa-dep-dl.bin | tr -d ' \n')
assert_eq "6.1 admin descarga la foto con bytes PNG reales" "$MAGIC" "89504e47"
HTTP "$BASE/api/admin/deposits/$TID1/image" -H "Cookie: $DEP_COOKIE"
assert_eq "6.2 el DUEÑO no re-descarga su foto → 403" "$R_CODE" "403"
HTTP "$BASE/api/admin/deposits/$TID1/image" -H "Cookie: $SUP_COOKIE"
assert_eq "6.3 soporte no ve fotos → 403" "$R_CODE" "403"
HTTP "$BASE/api/admin/deposits/$TID1/image"
assert_eq "6.4 sin sesión → 401" "$R_CODE" "401"
HTTP "$BASE/api/admin/deposits/$TID1/image" -H "Cookie: $ADM_COOKIE"
C404=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $ADM_COOKIE" "$BASE/api/admin/deposits/ckfakeid123456/image")
assert_eq "6.5 comprobante inexistente → 404" "$C404" "404"

# ══ 7. Validación de la revisión ═════════════════════════════════════════════
RV() { HTTP -X PATCH "$BASE/api/admin/deposits/$1" -H "$NOC" -H "Cookie: $ADM_COOKIE" -d "$2"; }
RV "$TID1" '{"decision":"accept"}'
assert_eq "7.1 aceptar SIN monto → 400" "$R_CODE" "400"
RV "$TID1" '{"decision":"reject","amountCents":1500}'
assert_eq "7.2 rechazar CON monto → 400" "$R_CODE" "400"
RV "$TID1" '{"decision":"accept","amountCents":0}'
assert_eq "7.3 monto 0 → 400" "$R_CODE" "400"
RV "$TID1" '{"decision":"accept","amountCents":500001}'
assert_eq "7.4 monto fuera de rango → 400" "$R_CODE" "400"
RV "$TID1" '{"decision":"accept","amountCents":150.5}'
assert_eq "7.5 monto con céntimos rotos → 400" "$R_CODE" "400"
RV "$TID1" '{"decision":"accept","amountCents":1500,"hacker":true}'
assert_eq "7.6 campo extra → 400 (cuerpo estricto)" "$R_CODE" "400"

# ══ 8. Rechazo: sin abono ════════════════════════════════════════════════════
RV "$TID2" '{"decision":"reject"}'
assert_eq "8.1 rechazar → 200" "$R_CODE" "200"
HTTP "$BASE/api/credits/deposits" -H "Cookie: $DEP_COOKIE"
REJ=$(node -e "const j=require(process.argv[1]);console.log(j.deposits.find(d=>d.id===process.argv[2]).status)" "$JTMP" "$TID2")
assert_eq "8.2 el usuario ve RECHAZADA" "$REJ" "rejected"
HTTP "$BASE/api/credits" -H "Cookie: $DEP_COOKIE"
assert_eq "8.3 el saldo sigue en 0" "$(JQ balanceCents)" "0"

# ══ 9. Aceptación: abono por el LIBRO + estado en el panel ══════════════════
RV "$TID1" '{"decision":"accept","amountCents":1500}'
assert_eq "9.1 aceptar S/ 15 → 200" "$R_CODE" "200"
assert_eq "9.2 respuesta trae el saldo nuevo" "$(JQ balanceCents)" "1500"
HTTP "$BASE/api/credits" -H "Cookie: $DEP_COOKIE"
assert_eq "9.3 el saldo REAL del usuario es 1500" "$(JQ balanceCents)" "1500"
HTTP "$BASE/api/credits/deposits" -H "Cookie: $DEP_COOKIE"
ACC=$(node -e "const j=require(process.argv[1]);const d=j.deposits.find(x=>x.id===process.argv[2]);console.log(d.status+'/'+d.amountCents)" "$JTMP" "$TID1")
assert_eq "9.4 el usuario ve ACEPTADA + S/ 15" "$ACC" "accepted/1500"
TX=$(T="$TID1" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.creditTransaction.count({where:{externalReference:'yape-deposit:'+process.env.T,type:'recharge',status:'confirmed'}}).then(n=>console.log(n)).finally(()=>p.\$disconnect())")
assert_eq "9.5 el LIBRO tiene la fila de recarga confirmada" "$TX" "1"
DEPU=$(uidof "$DEP")
LG=$(U="$DEPU" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.activityLog.count({where:{userId:process.env.U,type:'credit_deposit'}}).then(n=>console.log(n)).finally(()=>p.\$disconnect())")
# 3 subidas (la 4ª la rebotó el cap) + 1 aprobación + 1 rechazo, todas del mismo usuario.
assert_eq "9.6 historial de la cuenta: 3 subidas + aprobación + rechazo" "$LG" "5"

# ══ 10. Idempotencia: la segunda revisión NO abona ══════════════════════════
RV "$TID1" '{"decision":"accept","amountCents":1500}'
assert_eq "10.1 re-aceptar → 409" "$R_CODE" "409"
RV "$TID1" '{"decision":"reject"}'
assert_eq "10.2 re-rechazar → 409" "$R_CODE" "409"
TX=$(T="$TID1" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.creditTransaction.count({where:{externalReference:'yape-deposit:'+process.env.T}}).then(n=>console.log(n)).finally(()=>p.\$disconnect())")
assert_eq "10.3 el libro sigue en UNA fila" "$TX" "1"
HTTP "$BASE/api/credits" -H "Cookie: $DEP_COOKIE"
assert_eq "10.4 el saldo NO se duplicó" "$(JQ balanceCents)" "1500"

# ══ 11. El owner también revisa ══════════════════════════════════════════════
ROLE "$ADM" owner
RV "$TID3" '{"decision":"accept","amountCents":2500}'
assert_eq "11.1 owner acepta S/ 25 → 200" "$R_CODE" "200"
HTTP "$BASE/api/credits" -H "Cookie: $DEP_COOKIE"
assert_eq "11.2 saldo acumulado 4000" "$(JQ balanceCents)" "4000"

# ══ 12. Sin YAPE_PHONE la función se apaga ══════════════════════════════════
# El standalone server.js carga el .env del DIRECTORIO DESDE EL QUE ARRANCA
# (hallazgo de esta fase): si arranca desde la raíz del proyecto, lee el
# ./.env real y «resucita» la variable aunque el proceso no la lleve. Para la
# prueba se arranca desde .next/standalone (qa-env.sh reescribe SU .env sin
# YAPE) — el .env real del proyecto no se toca.
pkill -f "standalone/server.js" 2>/dev/null
for i in $(seq 1 30); do pgrep -f "standalone/server.js" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
unset YAPE_PHONE
# La prueba pide el standalone .env SIN YAPE_PHONE (desde v5.5 qa-env.sh lo
# preserva): se quita SOLO para esta sección y se devuelve al final de la 13.
sed -i '/^YAPE_PHONE=/d' .next/standalone/.env
( cd .next/standalone && setsid nohup bun /home/z/my-project/.next/standalone/server.js > /home/z/my-project/server.log 2>&1 & )
# Ruta ABSOLUTA con cwd=standalone: el proceso se llama "…/standalone/server.js"
# (kill-able por el patrón estándar de las suites) PERO carga el .env de SU
# directorio, que qa-env.sh dejó sin YAPE — así la función nace apagada.
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && break; sleep 1; done
sleep 1 # deja que el NUEVO proceso atienda (no el agonizante anterior)
HTTP "$BASE/api/credits/deposits" -H "Cookie: $DEP_COOKIE"
assert_eq "12.1 sin .env: enabled=false, sin número" "$(JQ enabled)/$(JQ phone)" "false/"
C=$(UP "$PNG" "no debe entrar" "$DEP_COOKIE")
assert_eq "12.2 subida apagada → 403" "$C" "403"

# ══ 13. El número Yape/Plin vive en BD y se configura desde el panel ════════
# (v5.4: DepositConfig + PATCH /api/admin/payments/yape, solo owner). El server
# de la sección 12 arrancó SIN YAPE_PHONE en el entorno: la BD decide sola —
# escenario exacto de un despliegue donde el .env perdió la variable. El actor
# DEP (promovido a owner, sin 2FA) no necesita código para estas llamadas.
DEP="$DEP" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.update({where:{username:process.env.DEP},data:{role:'owner'}}).then(()=>console.log('owner')).finally(()=>p.\$disconnect())" >/dev/null 2>&1
YAR="$JTMP.yape"
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -d "{\"username\":\"$DEP\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" -c "$YAR"

HTTP "$BASE/api/admin/payments/yape" -X PATCH -b "$YAR" -H "$NOC" -d '{"yapePhone":""}'
assert_eq "13.1 número vacío apaga la función" "$(JQ enabled)" "false"
HTTP "$BASE/api/credits/deposits" -b "$DEP_COOKIE"
assert_eq "13.2 el usuario deja de ver la tarjeta (env sin YAPE, BD vacía)" "$(JQ enabled)/$(JQ phone)" "false/"
HTTP "$BASE/api/admin/payments/yape" -X PATCH -b "$YAR" -H "$NOC" -d '{"yapePhone":"951 213 845"}'
assert_eq "13.3 guardar número → normalizado y activo" "$(JQ enabled)/$(JQ yapePhone)" "true/951213845"
HTTP "$BASE/api/credits/deposits" -b "$DEP_COOKIE"
assert_eq "13.4 el usuario vuelve a ver el número SIN tocar el .env" "$(JQ enabled)/$(JQ phone)" "true/951213845"

# Solo-owner: un soporte recibe 403 al intentar guardar el número de cobro
# (ADM queda promovido a owner por secciones anteriores de esta suite).
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -d "{\"username\":\"$SUP\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" -c "$JTMP.a2"
HTTP "$BASE/api/admin/payments/yape" -X PATCH -b "$JTMP.a2" -H "$NOC" -d '{"yapePhone":"999999999"}'
assert_eq "13.5 un soporte no guarda el número → 403" "$R_CODE" "403"

DEP="$DEP" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.depositConfig.deleteMany().then(()=>console.log('cfg fuera')).finally(()=>p.\$disconnect())" >/dev/null 2>&1

# La variable vuelve al standalone .env (el .env raíz es la fuente).
grep '^YAPE_PHONE=' .env >> .next/standalone/.env 2>/dev/null || true

# ── Limpieza ─────────────────────────────────────────────────────────────────
DEP="$DEP" ADM="$ADM" SUP="$SUP" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.depositTicket.deleteMany({});await p.creditTransaction.deleteMany({});await p.creditAccount.deleteMany({});await p.depositConfig.deleteMany({}).catch(()=>{});await p.user.deleteMany({where:{username:{in:[process.env.DEP,process.env.ADM,process.env.SUP]}}});console.log('limpio')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1

rm -f /tmp/qa-dep.png /tmp/qa-dep.txt /tmp/qa-dep-big.png /tmp/qa-dep-dl.bin
echo ""
if [ "$FAILED" = 0 ]; then echo "════════ RESULTADO: TODO EN ORDEN ════════"; else echo "════════ RESULTADO: $FAILED FALLOS ════════"; fi
exit $FAILED
