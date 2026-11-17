#!/usr/bin/env bash
# QA E2E — AUDITORÍA DE ACCIONES DE ADMIN + CANCELACIÓN DEL CORREO (v6.5).
#
# Dos sistemas nuevos, un solo archivo:
#   A. Admin · Auditoría: toda mutación del staff queda marcada admin:true en
#      ActivityLog (con actorId = staff y, si aplica, userId = cuenta afectada)
#      y la sección /panel/admin/auditoria (API /api/admin/auditoria) la lista.
#      Cubre: el owner edita → aparece con SU nombre y la cuenta afectada; un
#      usuario normal NO puede leer la auditoría; solo se listan acciones admin.
#   C. El correo de verificación ahora trae ACEPTAR/RECHAZAR: aceptar = código
#      en el panel (igual que siempre); rechazar = enlace de cancelación con
#      secreto de 256 bits que el receptor del buzón puede usar SIN cuenta ni
#      sesión. Cubre: fila con cancelHash, enlace válido anula la fila, el
#      código deja de verificar, reuso → página neutra (sin oráculo).
#
# ORDEN IMPORTANTE: la sección C va ANTES de suspender cuentas — la suspensión
# cierra TODAS las sesiones de la cuenta afectada (comportamiento correcto del
# producto) y la cookie de la víctima moriría a mitad de suite.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
OWNER="qaauo$STAMP"
USER1="qaauu$STAMP"
# Token de cancelación de QA: 43 chars base64url (32 bytes), el formato exacto
# que exige la ruta.
CSECRET=$(node -e 'console.log(require("crypto").randomBytes(32).toString("base64url"))')
[ ${#CSECRET} -eq 43 ] && ok "secreto de cancelación: 43 chars base64url" || bad "longitud del secreto (${#CSECRET})"

echo "== 0. Postgres + servidor standalone =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -5 server.log; exit 1; }

REG() {
  local XFF="10.9.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
HTTP() { # → /tmp/qa-aud.json, R_CODE
  local XFF="10.9.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  R_CODE=$(curl -sS -o /tmp/qa-aud.json -w '%{http_code}' -H "X-Forwarded-For: $XFF" "${@:2}" "$1" 2>&1) || R_CODE=999
}
BODY() { cat /tmp/qa-aud.json; }
dbn() { node --env-file=.env -e "$1" "${@:2}"; }

echo "== 1. Cuentas de prueba =="
CK_O=$(REG "$OWNER") && [ -n "$CK_O" ] && ok "owner con sesión" || { bad "sin cookie owner"; exit 1; }
dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.update({where:{username:'$OWNER'},data:{role:'owner'}}).then(()=>console.log('ok')).finally(()=>p.\$disconnect())" >/dev/null
CK_U=$(REG "$USER1") && [ -n "$CK_U" ] && ok "usuario normal con sesión" || { bad "sin cookie usuario"; exit 1; }
UID1=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$USER1'}}).then(u=>console.log(u.id)).finally(()=>p.\$disconnect())")
OID1=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$OWNER'}}).then(u=>console.log(u.id)).finally(()=>p.\$disconnect())")

echo "== C. Aceptar / cancelar el correo de verificación (la sesión del usuario"
echo "     debe estar VIVA aquí: la suspensión de la sección A la cerraría) =="
# C1: el usuario fija su correo → fila de verificación con cancelHash (el
# producto genera el secreto; solo viaja por correo).
EMAIL_U="qaau.$STAMP@atarama.test"
HTTP "$BASE/api/profile" -X PATCH -H "Cookie: $CK_U" -H 'Content-Type: application/json' -d '{"email":"'"$EMAIL_U"'"}'
[ "$R_CODE" = 200 ] && ok "correo fijado (PATCH profile)" || bad "PATCH profile: $R_CODE"
OUT=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.emailVerificationToken.findFirst({where:{userId:'$UID1'},orderBy:{createdAt:'desc'}}).then(r=>console.log(r&&r.cancelHash&&r.cancelHash.length===64?'hash-ok':'hash-mal')).finally(()=>p.\$disconnect())")
[ "$OUT" = "hash-ok" ] && ok "la fila nace con cancelHash (secreto de 256 bits, solo hash en BD)" || bad "cancelHash: $OUT"
# C2: sembramos código y cancelación CONOCIDOS (el crudo real solo viaja en el correo).
dbn "const{createHash}=require('crypto');const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const r=await p.emailVerificationToken.findFirst({where:{userId:'$UID1'},orderBy:{createdAt:'desc'}});await p.emailVerificationToken.update({where:{id:r.id},data:{codeHash:createHash('sha256').update('654321').digest('hex'),cancelHash:createHash('sha256').update(process.argv[1]).digest('hex')}})})().finally(()=>p.\$disconnect())" "$CSECRET" >/dev/null
# C3: token basura → página NEUTRA (mismo texto que un token usado: sin oráculo).
HTTP "$BASE/api/profile/email/cancel?token=000000000000000000000000000000000000000000000000000"
BODY | grep -q "ya no está activo" && ok "token malformado: página neutra" || bad "token basura: $(head -c 120 /tmp/qa-aud.json)"
# C4: el enlace REAL del correo cancela la verificación (sin cookie: es del dueño del buzón).
HTTP "$BASE/api/profile/email/cancel?token=$CSECRET"
echo "     [debug] C4 http=$R_CODE" >&2
BODY | grep -q "anulado" && ok "el enlace del correo ANULA la verificación (sin cuenta ni sesión)" || bad "cancelar: $R_CODE"
# C5: una vez cancelado, el código YA NO verifica.
HTTP "$BASE/api/profile/email/verify" -X POST -H "Cookie: $CK_U" -H 'Content-Type: application/json' -d '{"code":"654321"}'
[ "$R_CODE" = 400 ] && ok "tras cancelar: el código ya no verifica (fila anulada)" || bad "verify tras cancel: $R_CODE"
# C6: reuso del enlace → neutra (usado), no un error distinto.
HTTP "$BASE/api/profile/email/cancel?token=$CSECRET"
BODY | grep -q "ya no está activo" && ok "reuso del enlace: página neutra (sin oráculo)" || bad "reuso: $R_CODE"
# C7: la cancelación queda en el historial del usuario.
sleep 1
OUT=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.activityLog.findFirst({where:{type:'email_verify_cancelled',detail:{contains:'$EMAIL_U'}}}).then(r=>console.log(r?'hist-ok':'hist-mal:'+r)).catch(e=>console.log('q-err:'+e.message)).finally(()=>p.\$disconnect())")
[ "$OUT" = "hist-ok" ] && ok "email_verify_cancelled en el historial del usuario" || bad "historial cancel: $OUT"

echo "== A. Auditoría de acciones de admin =="
# A4: un usuario NORMAL no puede leer la auditoría (su cookie vive TODAVÍA: la
# suspensión de abajo la cerraría — por eso este check va antes).
HTTP "$BASE/api/admin/auditoria" -H "Cookie: $CK_U"
[ "$R_CODE" = 403 ] && ok "usuario normal: 403 en /admin/auditoria" || bad "403 esperado: $R_CODE"
# A5: sin sesión → 401.
HTTP "$BASE/api/admin/auditoria"
[ "$R_CODE" = 401 ] && ok "sin sesión: 401" || bad "401 esperado: $R_CODE"

# A6: atribución en DEPÓSITOS (la revisión viaja por lib/deposits con
# tx.activityLog.create — ahí NO opera la deducción de actorId de logActivity):
# el actor debe ser el STAFF y la cuenta afectada el depositante.
echo "     [A6] sembrando depósito externo pendiente para el usuario…"
TICKET=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.depositTicket.create({data:{userId:'$UID1',image:Buffer.from([137,80,78,71,13,10,26,10,1,2,3,4]),mimeType:'image/png',description:'QA audit'}}).then(t=>console.log(t.id)).catch(e=>console.log('ERR:'+e.message)).finally(()=>p.\$disconnect())")
HTTP "$BASE/api/admin/deposits/$TICKET" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"decision":"reject"}'
[ "$R_CODE" = 200 ] && ok "owner rechaza el depósito externo" || bad "rechazo depósito: $R_CODE ($TICKET)"
HTTP "$BASE/api/admin/auditoria" -H "Cookie: $CK_O"
OUT=$(node -e '
const j=JSON.parse(require("fs").readFileSync("/tmp/qa-aud.json","utf8"));
const ev=(j.events||[]).find(e=>e.type==="credit_deposit");
console.log(ev?[ev.actor.startsWith("qaauo"),ev.target.startsWith("qaauu")].join("|"):"sin-evento")')
[ "$OUT" = "true|true" ] && ok "auditoría depósito: actor = staff, cuenta afectada = depositante" || bad "atribución depósito: $OUT"
# A7: atribución en TICKETS (respuesta del staff al usuario).
XFF="10.9.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
curl -sS -o /tmp/qa-aud.json -w '%{http_code}' -X POST "$BASE/api/support/tickets" -H "Cookie: $CK_U" -H "X-Forwarded-For: $XFF" -F 'category=pago_recarga' -F 'body=pregunta de prueba de la auditoría' >/dev/null
TK=$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-aud.json","utf8"));console.log(j.id||"")')
[ -n "$TK" ] && ok "usuario abre ticket" || bad "ticket: $(head -c 120 /tmp/qa-aud.json)"
HTTP "$BASE/api/admin/support/tickets/$TK" -X POST -H "Cookie: $CK_O" -F 'body=respuesta del soporte'
[ "$R_CODE" = 200 ] && ok "staff responde el ticket" || bad "responder: $R_CODE"
HTTP "$BASE/api/admin/auditoria" -H "Cookie: $CK_O"
OUT=$(node -e '
const j=JSON.parse(require("fs").readFileSync("/tmp/qa-aud.json","utf8"));
const ev=(j.events||[]).find(e=>e.type==="ticket_reply");
console.log(ev?[ev.actor.startsWith("qaauo"),ev.target.startsWith("qaauu")].join("|"):"sin-evento")')
[ "$OUT" = "true|true" ] && ok "auditoría ticket: actor = staff, cuenta afectada = usuario" || bad "atribución ticket: $OUT"


# A1: el owner SUSPENDE y REACTIVA al usuario (dos mutaciones de staff). La
# suspensión cierra las sesiones de la víctima: por eso va tras los checks A4/A5.
HTTP "$BASE/api/admin/users/$UID1" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":true}'
[ "$R_CODE" = 200 ] && ok "owner suspende al usuario" || bad "suspender: $R_CODE"
HTTP "$BASE/api/admin/users/$UID1" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":false}'
[ "$R_CODE" = 200 ] && ok "owner reactiva al usuario" || bad "reactivar: $R_CODE"
# A2: la auditoría lista AMBAS con el ACTOR (staff) y la CUENTA AFECTADA.
sleep 1
HTTP "$BASE/api/admin/auditoria" -H "Cookie: $CK_O"
OUT=$(node -e '
const j=JSON.parse(require("fs").readFileSync("/tmp/qa-aud.json","utf8"));
const ev=j.events||[];
const susp=ev.filter(e=>e.type==="account_suspended"&&e.actor.startsWith("qaauo")&&e.target.startsWith("qaauu")).length;
const rea=ev.filter(e=>e.type==="account_unsuspended"&&e.actor.startsWith("qaauo")&&e.target.startsWith("qaauu")).length;
console.log([susp>=1,rea>=1].join("|"))')
[ "$R_CODE" = 200 ] && [ "$OUT" = "true|true" ] && ok "auditoría: actor (staff) y cuenta afectada correctos" || bad "auditoría: $R_CODE / $OUT"
# A3: SOLO eventos admin (nada de acciones del usuario sobre su cuenta).
OUT=$(node -e '
const j=JSON.parse(require("fs").readFileSync("/tmp/qa-aud.json","utf8"));
console.log((j.events||[]).every(e=>["role_changed","account_suspended","account_unsuspended","session_revoked","email_config","email_key","email_send","oidc_app","payment_config","payment_create","credit_deposit","reclamacion_respondida","ticket_reply","ticket_closed","profile_updated","password_changed"].includes(e.type)))')
[ "$OUT" = "true" ] && ok "la auditoría solo contiene tipos de acción de staff" || bad "tipos raros en auditoría: $OUT"
echo "== T. Plantilla con enlace de cancelación =="
OUT=$(bun -e "import {corporateEmail} from './src/lib/email/templates.ts';const e=corporateEmail({title:'T',intro:'I',code:'123456',links:[{label:'Cancelar',href:'https://x/cancel?token=abc'}],footer:'F'});console.log(e.html.includes('https://x/cancel?token=abc')&&e.html.includes('Cancelar')&&e.text.includes('https://x/cancel?token=abc')?'tpl-ok':'tpl-mal')" 2>/dev/null)
[ "$OUT" = "tpl-ok" ] && ok "plantilla corporativa: enlace secundario en HTML y texto plano" || bad "plantilla links: $OUT"

echo "== limpieza =="
dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.deleteMany({where:{OR:[{username:'$OWNER'},{username:'$USER1'}]}}).then(r=>console.log('limpio:'+r.count)).finally(()=>p.\$disconnect())" 2>/dev/null | tail -1

echo ""
echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
