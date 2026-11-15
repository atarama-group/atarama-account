#!/usr/bin/env bash
# QA LEGAL + ADJUNTOS — auditoría de la v5.7 sobre privacidad y archivos:
#  1. /privacidad y /legal responden 200 y sus pies muestran los TRES enlaces
#     (privacidad, legal, cookies); el landing los tiene; el panel también.
#  2. El export ZIP incluye las conversaciones de soporte CON sus adjuntos
#     (foto del usuario y PDF del staff) como archivos reales.
#  3. Borrar la cuenta purga tickets Y mensajes (bytea) — sin basura residual.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
PEO="lg$STAMP" OWN="lga$STAMP"
JTMP=/tmp/qa-lg.json
PNG=/tmp/qa-lg.png PDF=/tmp/qa-lg.pdf ZIP=/tmp/qa-lg.zip

HTTP() { curl -s -o "$JTMP" -w '%{http_code}' "${@:2}" "$1"; }

REG() {
  local XFF="10.9.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }

echo "== 0. Entorno =="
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

PEO="$PEO" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.OWN]}}});const ids=us.map(u=>u.id);const tks=await p.supportTicket.findMany({where:{userId:{in:ids}}});await p.supportMessage.deleteMany({where:{ticketId:{in:tks.map(t=>t.id)}}});await p.supportTicket.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1

node -e "const fs=require('fs');fs.writeFileSync('$PNG',Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0300050201cfa02d0d0000000049454e44ae426082','hex'));fs.writeFileSync('$PDF','%PDF-1.4\n%qa\n')"

echo "== 1b. Consentimiento en el registro (prueba del consentimiento) =="
XFF="10.9.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
CODE=$(curl -s -o "$JTMP" -w '%{http_code}' -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
  -H "X-Forwarded-For: $XFF" -d "{\"username\":\"nc$STAMP\",\"password\":\"$QA_PWD\"}")
assert_eq "registro SIN aceptar los términos: 400" "$CODE" 400
grep -q "Términos" "$JTMP" && ok "el error explica que debe aceptar los Términos" || bad "mensaje de error no nombra los Términos"
CREADA=$(PEO="nc$STAMP" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findUnique({where:{username:process.env.PEO}}).then(u=>console.log(u?"vive":"no")).catch(()=>console.log("no")).finally(()=>p.$disconnect())')
[ "$CREADA" = "no" ] && ok "sin consentimiento no se crea la cuenta" || bad "la cuenta se creó igual (¡grave!)"

echo "== 1. Páginas legales públicas: 200 y enlaces visibles =="
CODE=$(HTTP "$BASE/privacidad")
assert_eq "/privacidad responde" "$CODE" 200
grep -q 'href="/legal"' "$JTMP" && grep -q 'href="/cookies"' "$JTMP" && ok "/privacidad muestra los 3 enlaces legales" || bad "footer de privacidad incompleto"
CODE=$(HTTP "$BASE/legal")
assert_eq "/legal responde" "$CODE" 200
grep -q 'href="/privacidad"' "$JTMP" && grep -q 'href="/cookies"' "$JTMP" && ok "/legal muestra los 3 enlaces legales" || bad "footer de legal incompleto"
CODE=$(HTTP "$BASE/cookies")
grep -q 'href="/privacidad"' "$JTMP" && grep -q 'href="/legal"' "$JTMP" && ok "/cookies muestra los 3 enlaces legales" || bad "footer de cookies incompleto"
HTTP "$BASE/" >/dev/null
grep -q 'href="/privacidad"' "$JTMP" && ok "el LANDING muestra el enlace de privacidad" || bad "landing sin enlaces legales"

echo "== 2. El panel también (footer del shell con sesión) =="
CK_P=$(REG "$PEO") && [ -n "$CK_P" ] && ok "peón registrado" || { bad "sin cookie peón"; exit 1; }
CK_O=$(REG "$OWN") && [ -n "$CK_O" ] && ok "owner registrado" || bad "sin cookie owner"
ROLE "$OWN" owner >/dev/null && ok "owner promovido" || bad "promoción owner"
HTTP "$BASE/panel" -H "Cookie: $CK_P" >/dev/null
grep -q 'href="/legal"' "$JTMP" && grep -q 'href="/privacidad"' "$JTMP" && ok "el PANEL muestra los enlaces legales en su pie" || bad "panel sin enlaces legales"

echo "== 3. Export ZIP con soporte y sus adjuntos =="
CODE=$(HTTP "$BASE/api/support/tickets" -X POST -H "Cookie: $CK_P" -F "category=pago_recarga" -F "body=Me llegaron 40, mandé 50" -F "file=@$PNG;type=image/png")
assert_eq "ticket con foto: 201" "$CODE" 201
HTTP "$BASE/api/admin/support/tickets" -H "Cookie: $CK_O" >/dev/null
TID=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).tickets[0].id)')
CODE=$(HTTP "$BASE/api/admin/support/tickets/$TID" -X POST -H "Cookie: $CK_O" -F "body=Acreditamos la diferencia." -F "file=@$PDF;type=application/pdf")
assert_eq "staff responde con PDF: 200" "$CODE" 200
CODE=$(HTTP "$BASE/api/account/export" -X POST -H "Cookie: $CK_P")
assert_eq "export ZIP: 200" "$CODE" 200
mv "$JTMP" "$ZIP"
PEO="$PEO" node -e "
const fs=require('fs');
const {unzipSync}=require('fflate');
const z=unzipSync(fs.readFileSync('$ZIP'));
const names=Object.keys(z);
const json=JSON.parse(new TextDecoder().decode(z['datos.json']));
const s=json.soporte||{};
const c=json.cuenta||{};
if(!c.termsAcceptedAt)fallo('export sin termsAcceptedAt');
if(c.termsVersion!=='2026-11-15')fallo('termsVersion='+c.termsVersion);
const fallos=[];
if(s.total_tickets!==1)fallo('total_tickets='+s.total_tickets);
const t=s.entradas&&s.entradas[0];
if(!t)fallo('sin ticket en el JSON');
else{
  if(t.asunto!=='Problema con un pago o recarga')fallo('asunto='+t.asunto);
  if(!t.mensajes||t.mensajes.length!==2)fallo('mensajes='+(t.mensajes||[]).length);
  const adj=(t.mensajes||[]).map(m=>m.adjunto).filter(Boolean);
  if(adj.length!==2)fallo('adjuntos en JSON='+adj.length);
  for(const a of adj){if(!z[a])fallo('archivo falta en el ZIP: '+a);}
  const pdf=(t.mensajes||[]).find(m=>m.adjunto&&m.adjunto.endsWith('.pdf'));
  if(!pdf)fallo('el adjunto del staff (PDF) no está');
  const png=(t.mensajes||[]).find(m=>m.adjunto&&m.adjunto.endsWith('.png'));
  if(!png)fallo('el adjunto del usuario (foto) no está');
  if(pdf&&z[pdf.adjunto]){const head=new TextDecoder('latin1').decode(z[pdf.adjunto]).slice(0,5);if(head!=='%PDF-')fallo('el PDF exportado está corrupto: '+head);}
}
function fallo(x){fallos.push(x);}
if(fallos.length){console.log('FAILS: '+fallos.join(' | '));process.exit(1);}
console.log('ZIP con '+names.length+' entradas, soporte completo con foto y PDF');
" | grep -q "ZIP con" && ok "el export incluye el ticket, sus 2 mensajes y sus adjuntos reales (foto + PDF con magic intacto)" || bad "export de soporte incompleto"

echo "== 4. Borrar la cuenta purga tickets y adjuntos =="
PEO="$PEO" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.PEO}});const t=await p.supportTicket.findFirst({where:{userId:u.id}});console.log(t.id)})().finally(()=>p.$disconnect())' > /tmp/qa-tid.txt
TID2=$(cat /tmp/qa-tid.txt)
CODE=$(HTTP "$BASE/api/profile/account" -X DELETE -H 'Content-Type: application/json' -H "Cookie: $CK_P" -d "{\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
assert_eq "borrar cuenta: 200" "$CODE" 200
LEFT=$(PEO="$PEO" TID2="$TID2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.PEO}});const t=await p.supportTicket.findUnique({where:{id:process.env.TID2}});const m=await p.supportMessage.count({where:{ticketId:process.env.TID2}});console.log((u?"usuario-vive":"usuario-no")+" "+(t?"ticket-vive":"ticket-no")+" "+(m===0?"mensajes-no":"mensajes-viven"))})().finally(()=>p.$disconnect())')
[ "$LEFT" = "usuario-no ticket-no mensajes-no" ] && ok "borrado TOTAL: usuario, ticket y mensajes bytea purgados" || bad "residuo tras borrar: $LEFT"

echo "== 5. Limpieza =="
PEO="$PEO" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.OWN]}}});const ids=us.map(u=>u.id);const tks=await p.supportTicket.findMany({where:{userId:{in:ids}}});await p.supportMessage.deleteMany({where:{ticketId:{in:tks.map(t=>t.id)}}});await p.supportTicket.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1
pkill -f "standalone/server.js" 2>/dev/null
rm -f "$PNG" "$PDF" "$ZIP" "$JTMP" /tmp/qa-tid.txt

echo
if [ "$FAILED" = 0 ]; then
  echo "════════ RESULTADO: TODO EN ORDEN ════════"
else
  echo "════════ RESULTADO: $FAILED FALLOS ════════"
  exit 1
fi
