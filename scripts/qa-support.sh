#!/usr/bin/env bash
# QA SOPORTE — tickets de soporte como conversación (v5.7), de punta a punta:
# el usuario abre (asunto de la lista + descripción + adjunto opcional), el
# staff responde con adjuntos (PDF), el usuario replica, y cualquiera cierra.
# Más: validación de asunto/cuerpo/adjunto por magic bytes, 404 a extraños
# (ticket ajeno y adjunto ajeno), caps (5 abiertos por usuario), rate limits,
# testigos de actividad en AMBOS lados y cerrado = sin más mensajes.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
PEO="tk$STAMP" PEO2="tk2$STAMP" OWN="tka$STAMP"
NOC='Content-Type: application/json'
JTMP=/tmp/qa-sup.json
PNG=/tmp/qa-sup.png PDF=/tmp/qa-sup.pdf TXT=/tmp/qa-sup.txt

HTTP() { curl -s -o "$JTMP" -w '%{http_code}' "${@:2}" "$1"; }

REG() {
  local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }
# ACT: ¿existe un evento de actividad de TIPO para el usuario USER?
ACT() { PEO_ID="$2" TYPE="$1" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.PEO_ID}});const a=await p.activityLog.findFirst({where:{type:process.env.TYPE,userId:u.id}});console.log(a?"ok":"no")})().finally(()=>p.$disconnect())'; }

echo "== 0. Entorno: postgres + push (crea SupportTicket/Message si faltaban) + server =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
bunx prisma db push --skip-generate >/dev/null 2>&1 || true
pkill -f "standalone/server.js" 2>/dev/null
for i in $(seq 1 30); do pgrep -f "standalone/server.js" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# Pre-limpieza: solo la BD embebida de QA.
PEO="$PEO" PEO2="$PEO2" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.PEO2,process.env.OWN]}}});const ids=us.map(u=>u.id);const tks=await p.supportTicket.findMany({where:{userId:{in:ids}}});await p.supportMessage.deleteMany({where:{ticketId:{in:tks.map(t=>t.id)}}});await p.supportTicket.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1

# Adjuntos de prueba: PNG real (magic bytes), PDF mínimo y un TXT prohibido.
node -e "const fs=require('fs');fs.writeFileSync('$PNG',Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0300050201cfa02d0d0000000049454e44ae426082','hex'));fs.writeFileSync('$PDF','%PDF-1.4\n%qa-fake-but-magic\n')"
echo "contenido de prueba" > "$TXT"

echo "== 1. Sin sesión: 401 en cola, crear y cola staff =="
CODE=$(HTTP "$BASE/api/support/tickets")
assert_eq "cola de tickets sin sesión" "$CODE" 401
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -F "category=pago_recarga" -F "body=x")
assert_eq "crear sin sesión" "$CODE" 401
CODE=$(HTTP "$BASE/api/admin/support/tickets")
assert_eq "cola staff sin sesión" "$CODE" 401

echo "== 2. Cuentas y validación de creación =="
CK_P=$(REG "$PEO") && [ -n "$CK_P" ] && ok "peón registrado" || { bad "sin cookie peón"; exit 1; }
CK_P2=$(REG "$PEO2") && [ -n "$CK_P2" ] && ok "segundo peón registrado" || bad "sin cookie peón2"
CK_O=$(REG "$OWN") && [ -n "$CK_O" ] && ok "owner registrado" || bad "sin cookie owner"
ROLE "$OWN" owner >/dev/null && ok "owner promovido" || bad "promoción owner"
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=asuntolibre" -F "body=hola")
assert_eq "asunto fuera de la lista: 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=pago_recarga" -F "body=")
assert_eq "sin descripción: 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=pago_recarga" -F "body=adjunto falso" -F "file=@$TXT;type=image/png")
assert_eq "adjunto con mime mentiroso: 400 (magic bytes mandan)" "$CODE" 400
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=pago_recarga" -F "body=Yape no me abonó S/20, adjunto captura" -F "file=@$PNG;type=image/png")
assert_eq "crear ticket con foto: 201" "$CODE" 201
ACT ticket_created "$PEO" >/dev/null && ACTv=$(ACT ticket_created "$PEO") && [ "$ACTv" = "ok" ] && ok "testigo ticket_created en el historial del peón" || bad "sin testigo de creación"
CODE=$(HTTP "$BASE/api/support/tickets" -H "Cookie: $CK_P")
grep -q '"status":"open"' "$JTMP" && grep -q '"messages":1' "$JTMP" && ok "la cola del peón: 1 ticket open con 1 mensaje" || bad "cola del peón mal: $(head -c 150 "$JTMP")"

echo "== 3. Permisos: extraños fuera, staff dentro =="
TID=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).tickets[0].id)')
CODE=$(HTTP "$BASE/api/support/tickets/$TID" -H "Cookie: $CK_P2")
assert_eq "ticket ajeno: 404 al peón2" "$CODE" 404
HTTP "$BASE/api/support/tickets/$TID" -H "Cookie: $CK_P" >/dev/null
MID=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).messages[0].id)')
CODE=$(HTTP "$BASE/api/support/tickets/$TID/file/$MID" -H "Cookie: $CK_P2")
assert_eq "adjunto ajeno: 404 al peón2" "$CODE" 404
CODE=$(HTTP "$BASE/api/admin/support/tickets" -H "Cookie: $CK_P")
assert_eq "cola staff al peón: 403" "$CODE" 403
CODE=$(HTTP "$BASE/api/admin/support/tickets?status=open" -H "Cookie: $CK_O")
grep -q "\"username\":\"$PEO\"" "$JTMP" && ok "la cola staff ve el ticket con el username" || bad "cola staff sin username: $(head -c 150 "$JTMP")"
CODE=$(HTTP "$BASE/api/admin/support/tickets/$TID" -H "Cookie: $CK_O")
grep -q '"senderRole":"user"' "$JTMP" && ok "el staff lee la conversación" || bad "conversación staff vacía"
MIDU=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).messages[0].id)')
CODE=$(HTTP "$BASE/api/support/tickets/$TID/file/$MIDU" -H "Cookie: $CK_O")
assert_eq "el staff descarga la foto del usuario" "$CODE" 200
CODE=$(HTTP "$BASE/api/admin/support/tickets/$TID" -X POST -H "Cookie: $CK_O" -F "body=Revisamos tu pago: está en verificación, en breve se acredita." -F "file=@$PDF;type=application/pdf")
assert_eq "staff responde con PDF: 200" "$CODE" 200
CODE=$(HTTP "$BASE/api/admin/support/tickets/$TID" -H "Cookie: $CK_O")
grep -q '"status":"answered"' "$JTMP" && ok "ticket en answered tras responder el staff" || bad "estado tras respuesta staff: $(head -c 120 "$JTMP")"
MIDS=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).messages.find(m=>m.senderRole==="staff").id)')
CODE=$(HTTP "$BASE/api/support/tickets/$TID/file/$MIDS" -H "Cookie: $CK_P")
[ "$CODE" = 200 ] && head -c 5 /dev/null; PDFOK=$(curl -s -H "Cookie: $CK_P" "$BASE/api/support/tickets/$TID/file/$MIDS" | head -c 5)
[ "$PDFOK" = "%PDF-" ] && ok "el peón descarga el PDF del staff (magic bytes reales)" || bad "el PDF llegó roto ($PDFOK)"

echo "== 4. La conversación continúa y se cierra =="
CODE=$(HTTP "$BASE/api/support/tickets/$TID" -X POST -H "Cookie: $CK_P" -F "body=Ok, espero. Gracias.")
assert_eq "peón responde: 200" "$CODE" 200
CODE=$(HTTP "$BASE/api/support/tickets/$TID" -H "Cookie: $CK_P")
grep -q '"status":"open"' "$JTMP" && ok "la respuesta del usuario lo vuelve open (de nuevo en la cola staff)" || bad "estado tras respuesta del usuario"
ACTv=$(ACT ticket_reply "$PEO") && [ "$ACTv" = "ok" ] && ok "testigo ticket_reply del peón" || bad "sin testigo de respuesta"
# La respuesta del STAFF deja el testigo en el historial del USUARIO (así se
# entera desde su panel), no en el del staff.
STAFFREPLY=$(PEO_ID="$PEO" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.PEO_ID}});const a=await p.activityLog.findFirst({where:{userId:u.id,detail:{contains:"El soporte respondió"}}});console.log(a?"ok":"no")})().finally(()=>p.$disconnect())')
[ "$STAFFREPLY" = "ok" ] && ok "el testigo de la respuesta del staff quedó en el historial del PEÓN" || bad "sin testigo para el usuario"
CODE=$(HTTP "$BASE/api/admin/support/tickets/$TID/close" -X POST -H "Cookie: $CK_O")
assert_eq "staff cierra: 200" "$CODE" 200
CODE=$(HTTP "$BASE/api/support/tickets/$TID" -X POST -H "Cookie: $CK_P" -F "body=otro más")
assert_eq "cerrado no admite mensajes: 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/support/tickets/$TID" -H "Cookie: $CK_P")
grep -q '"closedBy":"'"$OWN"'"' "$JTMP" && ok "el ticket recuerda quién lo cerró" || bad "sin closedBy"
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=otros" -F "body=Segunda consulta aparte")
assert_eq "segundo ticket: 201" "$CODE" 201
TID2=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).id)')
CODE=$(HTTP "$BASE/api/support/tickets/$TID2/close" -X POST -H "Cookie: $CK_P")
assert_eq "el USUARIO también puede cerrar su ticket: 200" "$CODE" 200

echo "== 5. Cap: máximo 5 tickets abiertos por usuario =="
for i in 1 2 3 4 5; do
  CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=otros" -F "body=numero $i")
done
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=otros" -F "body=el sexto")
assert_eq "el 6º abierto: rechazado por cap" "$CODE" 400
grep -q 'tickets abiertos' "$JTMP" && ok "el mensaje es el del cap (no el rate limit)" || bad "error equivocado: $(head -c 150 "$JTMP")"

echo "== 6. Limpieza =="
PEO="$PEO" PEO2="$PEO2" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.PEO2,process.env.OWN]}}});const ids=us.map(u=>u.id);const tks=await p.supportTicket.findMany({where:{userId:{in:ids}}});await p.supportMessage.deleteMany({where:{ticketId:{in:tks.map(t=>t.id)}}});await p.supportTicket.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1
pkill -f "standalone/server.js" 2>/dev/null
rm -f "$PNG" "$PDF" "$TXT" "$JTMP"

echo
if [ "$FAILED" = 0 ]; then
  echo "════════ RESULTADO: TODO EN ORDEN ════════"
else
  echo "════════ RESULTADO: $FAILED FALLOS ════════"
  exit 1
fi
