#!/usr/bin/env bash
# QA NOTIFICACIONES (v6.9) — de punta a punta:
#  A. Preferencias por categoría (GET/POST, validación, historial notify_prefs).
#  B. INGESTA de apps hermanas: POST /api/apps/notifications con Basic auth
#     (client_id + client_secret) — guarda la fila, escribe el historial
#     app_notification y respeta el 404 neutro para targets sin autorización.
#  C. Lectura/mark-read del feed (Panel → Conectadas).
#  D. Límite por app (60/min) con una app segunda dedicada al martilleo.
#
# Los CORREOS no son observables aquí a propósito: la QA corre sin proveedor
# configurado (sendEmail devuelve ok:false y notify() calla). Lo observable
# (filas, historial, preferencias, códigos HTTP) es lo que se verifica.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
PEO="no$STAMP" PEO2="no2$STAMP" OWN="noa$STAMP"
APP_A="NotifApp-A-$STAMP" APP_B="NotifApp-B-$STAMP"
NOC='Content-Type: application/json'
JTMP=/tmp/qa-notif.json
CALLBACK=http://localhost:9099/cb

HTTP() { curl -s -o "$JTMP" -w '%{http_code}' "${@:2}" "$1"; }
JGET() { node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-notif.json","utf8"));console.log(String(j?.'"$1"' ?? ""))'; }
BASIC() { printf '%s' "$1" | base64 -w0; }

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
ACT() { USER_U="$2" TYPE="$1" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.USER_U}});const a=await p.activityLog.findFirst({where:{type:process.env.TYPE,userId:u.id}});console.log(a?"ok":"no")})().finally(()=>p.$disconnect())'; }
# AUTHZ: inserta (o repara) la autorización OIDC de USER sobre CLIENT — el
# baile completo de consentimiento lo cubre qa-oidc; aquí lo que se prueba es
# la INGESTA, así que la fila se siembra por la puerta de la BD.
AUTHZ() { C="$1" U="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const c=await p.oidcClient.findUnique({where:{clientId:process.env.C}});const u=await p.user.findUnique({where:{username:process.env.U}});await p.oidcAuthorization.upsert({where:{userId_clientId:{userId:u.id,clientId:process.env.C}},create:{clientId:process.env.C,userId:u.id},update:{lastAuthorizedAt:new Date()}});console.log("ok")})().finally(()=>p.$disconnect())'; }
# APPNOTI-RESET: borra las notificaciones de la app $1 para el usuario $2
CLEAN_NOTI() { C="$1" U="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const c=await p.oidcClient.findUnique({where:{clientId:process.env.C}});const u=await p.user.findUnique({where:{username:process.env.U}});await p.appNotification.deleteMany({where:{clientId:c.clientId,userId:u.id}});console.log("ok")})().finally(()=>p.$disconnect())'; }

echo "== 0. Entorno: postgres + push (columnas v6.9 y AppNotification) + server =="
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
PEO="$PEO" PEO2="$PEO2" OWN="$OWN" AA="$APP_A" AB="$APP_B" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.PEO2,process.env.OWN]}}});const ids=us.map(u=>u.id);await p.appNotification.deleteMany({where:{userId:{in:ids}}});await p.oidcAuthorization.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});await p.oidcClient.deleteMany({where:{name:{in:[process.env.AA,process.env.AB]}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1

echo "== 1. Cuentas =="
CK_P=$(REG "$PEO") && [ -n "$CK_P" ] && ok "peón registrado" || { bad "sin cookie peón"; exit 1; }
CK_P2=$(REG "$PEO2") && [ -n "$CK_P2" ] && ok "peón2 registrado" || bad "sin cookie peón2"
CK_O=$(REG "$OWN") && [ -n "$CK_O" ] && ok "owner registrado" || bad "sin cookie owner"
ROLE "$OWN" owner >/dev/null && ok "owner promovido" || bad "promoción owner"

echo "== 2. Preferencias: 401 anónimo, defaults, toggle y validación =="
CODE=$(HTTP "$BASE/api/account/notify-prefs")
assert_eq "preferencias sin sesión → 401" "$CODE" 401
CODE=$(HTTP "$BASE/api/account/notify-prefs" -H "Cookie: $CK_P")
assert_eq "GET preferencias con sesión" "$CODE" 200
assert_eq "defaults: money" "$(JGET money)" "true"
assert_eq "defaults: support" "$(JGET support)" "true"
assert_eq "defaults: apps" "$(JGET apps)" "true"
CODE=$(HTTP "$BASE/api/account/notify-prefs" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{"money":false}')
assert_eq "POST money=false" "$CODE" 200
assert_eq "responde money=false" "$(JGET money)" "false"
CODE=$(HTTP "$BASE/api/account/notify-prefs" -H "Cookie: $CK_P")
assert_eq "GET refleja money=false" "$(JGET money)" "false"
CODE=$(HTTP "$BASE/api/account/notify-prefs" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{}')
assert_eq "POST vacío → 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/account/notify-prefs" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{"money":"sí"}')
assert_eq "POST booleano inválido → 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/account/notify-prefs" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{"security":false}')
assert_eq "POST campo ajeno (security no es configurable) → 400" "$CODE" 400
[ "$(ACT notify_prefs "$PEO")" = "ok" ] && ok "historial: notify_prefs quedó en la cuenta" || bad "sin evento notify_prefs"
CODE=$(HTTP "$BASE/api/account/notify-prefs" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{"money":true}')
assert_eq "restaurar money=true" "$(JGET money)" "true"

echo "== 3. Registro de las dos apps del test (owner) =="
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H "$NOC" \
  -d "{\"name\":\"$APP_A\",\"redirectUris\":[\"$CALLBACK\"]}")
assert_eq "app A registrada" "$CODE" 200
CID=$(JGET app.clientId); CSEC=$(JGET clientSecret)
[ -n "$CID" ] && [ -n "$CSEC" ] && ok "app A: client_id + secret en claro (una sola vez)" || bad "app A sin credenciales"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H "$NOC" \
  -d "{\"name\":\"$APP_B\",\"redirectUris\":[\"$CALLBACK\"]}")
assert_eq "app B registrada" "$CODE" 200
CID2=$(JGET app.clientId); CSEC2=$(JGET clientSecret)

echo "== 4. Ingesta: autenticación de la app =="
B64_BAD=$(BASIC "$CID:secreto-malo-0000000000000000000000")
B64_OK=$(BASIC "$CID:$CSEC")
B64_UNKNOWN=$(BASIC "app_inexistente_000000000:xyz-xyz-xyz-xyz-xyz-xyz")
CLEAN_NOTI "$CID" "$PEO" >/dev/null
AUTHZ "$CID" "$PEO" >/dev/null && ok "PEO autorizó la app A (semilla BD)"
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -d '{"username":"'"$PEO"'","title":"t","body":"b"}')
assert_eq "ingesta sin auth → 401" "$CODE" 401
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_UNKNOWN" -d '{"username":"'"$PEO"'","title":"t","body":"b"}')
assert_eq "ingesta con client_id desconocido → 401" "$CODE" 401
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_BAD" -d '{"username":"'"$PEO"'","title":"t","body":"b"}')
assert_eq "ingesta con secret equivocado → 401" "$CODE" 401

echo "== 5. Ingesta: validación del cuerpo =="
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" -d '{"title":"t","body":"b"}')
assert_eq "sin destinatario → 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" -d '{"username":"'"$PEO"'","email":"a@b.pe","title":"t","body":"b"}')
assert_eq "dos destinatarios → 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" -d '{"username":"'"$PEO"'","title":"t","body":"b","url":"http://evil.example.com"}')
assert_eq "url http (no https) → 400" "$CODE" 400
LONG=$(node -e "console.log('x'.repeat(121))")
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" -d '{"username":"'"$PEO"'","title":"'"$LONG"'","body":"b"}')
assert_eq "título de 121 chars → 400" "$CODE" 400
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" -d '{"username":"usuario_fantasma","title":"t","body":"b"}')
assert_eq "usuario inexistente → 404 NEUTRO" "$CODE" 404
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" -d '{"username":"'"$PEO2"'","title":"t","body":"b"}')
assert_eq "usuario real SIN autorizar esta app → 404 NEUTRO (sin oráculo)" "$CODE" 404

echo "== 6. Ingesta feliz: filas, historial y dedup de CORREO (no de fila) =="
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" \
  -d '{"username":"'"$PEO"'","title":"Tu plan expira","body":"Renueva en la app","url":"https://app.example.com/renovar","kind":"billing"}')
assert_eq "aviso 1 → 201" "$CODE" 201
NID=$(JGET id); [ -n "$NID" ] && ok "fila creada con id" || bad "sin id de fila"
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" \
  -d '{"username":"'"$PEO"'","title":"Nuevo contenido","body":"Salió un capítulo nuevo"}')
assert_eq "aviso 2 (otro texto) → 201" "$CODE" 201
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" \
  -d '{"username":"'"$PEO"'","title":"Tu plan expira","body":"Renueva en la app","url":"https://app.example.com/renovar","kind":"billing"}')
assert_eq "aviso 3 (igual al 1) → 201: la FILA se guarda siempre" "$CODE" 201
[ "$(ACT app_notification "$PEO")" = "ok" ] && ok "historial: app_notification quedó en la cuenta" || bad "sin evento app_notification"

echo "== 7. Lectura y mark-read del feed =="
CODE=$(HTTP "$BASE/api/account/app-notifications")
assert_eq "feed sin sesión → 401" "$CODE" 401
CODE=$(HTTP "$BASE/api/account/app-notifications" -H "Cookie: $CK_P")
assert_eq "GET feed con sesión" "$CODE" 200
assert_eq "3 notificaciones guardadas" "$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-notif.json","utf8"));console.log(j.notifications.length)')" "3"
assert_eq "unread inicial" "$(JGET unread)" "3"
CODE=$(HTTP "$BASE/api/account/app-notifications" -X POST -H "Cookie: $CK_P")
assert_eq "mark-read todas" "$CODE" 200
CODE=$(HTTP "$BASE/api/account/app-notifications" -H "Cookie: $CK_P")
assert_eq "unread tras marcar" "$(JGET unread)" "0"
CODE=$(HTTP "$BASE/api/account/app-notifications" -X POST -H "Cookie: $CK_P2")
assert_eq "mark-read de OTRO usuario marca lo SUYO (0) y no lo ajeno" "$(JGET marked)" "0"

echo "== 8. Límite POR APP: 65 avisos con la app B → 429 (sin tocar a la A) =="
B64_OK2=$(BASIC "$CID2:$CSEC2")
HITS=0
for i in $(seq 1 65); do
  C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/apps/notifications" \
    -H 'Content-Type: application/json' -H "Authorization: Basic $B64_OK2" \
    -d '{"username":"usuario_fantasma","title":"t","body":"b"}')
  [ "$C" = "429" ] && HITS=$((HITS+1))
done
[ "$HITS" -ge 1 ] && ok "límite por app activo: $HITS respuestas 429 en 65" || bad "sin 429 en 65 avisos ($HITS)"
CODE=$(HTTP "$BASE/api/apps/notifications" -X POST -H "$NOC" -H "Authorization: Basic $B64_OK" -d '{"username":"'"$PEO"'","title":"A la app A no la tocó el martilleo","body":"b"}')
assert_eq "la app A sigue operativa tras el martilleo de la B" "$CODE" 201

echo "== 9. Limpieza =="
PEO="$PEO" PEO2="$PEO2" OWN="$OWN" AA="$APP_A" AB="$APP_B" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.PEO2,process.env.OWN]}}});const ids=us.map(u=>u.id);await p.appNotification.deleteMany({where:{userId:{in:ids}}});await p.oidcAuthorization.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});const apps=await p.oidcClient.findMany({where:{name:{in:[process.env.AA,process.env.AB]}}});await p.oidcAuthorization.deleteMany({where:{clientId:{in:apps.map(a=>a.clientId)}}});await p.emailAppKey.deleteMany({where:{oidcClientId:{in:apps.map(a=>a.clientId)}}});await p.oidcClient.deleteMany({where:{id:{in:apps.map(a=>a.id)}}});console.log('limpio')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1 \
  && ok "cuentas y apps de prueba eliminadas" || bad "la limpieza falló"

echo
if [ "$FAILED" = 0 ]; then
  echo "════════ RESULTADO: TODO EN ORDEN ════════"
else
  echo "════════ RESULTADO: $FAILED FALLOS ════════"
  exit 1
fi
