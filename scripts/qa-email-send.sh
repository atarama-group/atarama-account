#!/usr/bin/env bash
# QA E2E — Correo centralizado: el endpoint para las apps hermanas
# (POST /api/email/send con clave atma_), la gestión de claves y el envío
# manual de Admin · Email. Protecciones: auth por hash, revocación, límites
# por clave e IP, cuerpo estricto (sin `from`), tamaños máximos, auditoría en
# el historial y navegador (sección Aplicaciones + modal de envío). TODO en
# UNA llamada: el sandbox mata procesos entre llamadas.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
mkdir -p qa-shots

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
OWNER="qaown$STAMP"
PEON="qapeon$STAMP"
KEY_RESEND="re_QAsend$(date +%s)abcdefGHIJKLMNOP"
FROM_A="qa-send$STAMP@atarama.dev"

echo "== 0. Postgres + servidor standalone (build reciente) =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh   # DATABASE_URL/AUTH_SECRET estables + repara standalone/.env
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# Suite idempotente: apps, claves y proveedores empiezan limpios cada ejecución.
# PaymentAppKey TAMBIÉN: desde el módulo de pagos una app nace con clave de
# email Y de cobro — sin borrarla, el registro chocaba con el nombre único
# (P2002 → 400) cuando una corrida anterior murió antes de su limpieza.
CLEAN=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();Promise.all([p.emailConfig.deleteMany({}),p.emailAppKey.deleteMany({}),p.paymentAppKey.deleteMany({}),p.oidcClient.deleteMany({}),p.oidcCode.deleteMany({}),p.oidcToken.deleteMany({}),p.oidcSigningKey.deleteMany({})]).then(()=>console.log("ok")).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
[ "$CLEAN" = "ok" ] && ok "EmailConfig, claves de email/cobro y OIDC limpios" || bad "no se pudo limpiar"

# cookie(username): registra y entra; devuelve la cookie de sesión.
REG() {
  local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }
# HTTP / APP: guardan el cuerpo en /tmp/qa-send-body.json y devuelven el código.
HTTP() { local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"; curl -s -o /tmp/qa-send-body.json -w '%{http_code}' -H "X-Forwarded-For: $XFF" "${@:2}" "$1"; }
APP() { local XFF="10.8.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"; curl -s -o /tmp/qa-send-body.json -w '%{http_code}' -H "X-Forwarded-For: $XFF" -H "Authorization: Bearer $1" "${@:2}" "$BASE/api/email/send"; }

echo "== 1. Cuentas y proveedor activo (Resend con key de prueba) =="
CK_O=$(REG "$OWNER") && [ -n "$CK_O" ] && ok "owner registrado y con sesión" || { bad "sin cookie owner"; exit 1; }
ROLE "$OWNER" owner >/dev/null && ok "promovido a owner" || bad "promoción owner"
CK_P=$(REG "$PEON") && [ -n "$CK_P" ] && ok "peón registrado (cuenta user)" || bad "sin cookie peón"
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_O" -H 'Content-Type: application/json' \
  -d "{\"provider\":\"resend\",\"values\":{\"apiKey\":\"$KEY_RESEND\",\"fromEmail\":\"$FROM_A\",\"fromName\":\"Atarama\"}}")
[ "$CODE" = 200 ] && ok "Resend configurado (key de prueba)" || bad "PUT resend devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"provider":"resend"}')
[ "$CODE" = 200 ] && ok "Resend activo" || bad "activar resend devolvió $CODE"

echo "== 2. Aplicaciones: registrar una app = client_id + clave email =="
CODE=$(HTTP "$BASE/api/admin/email/keys")
[ "$CODE" = 401 ] && ok "sin sesión: 401" || bad "GET keys sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email/keys" -H "Cookie: $CK_P")
[ "$CODE" = 403 ] && ok "el peón no ve claves: 403" || bad "GET keys peón devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email/keys" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"name":"X"}')
[ "$CODE" = 405 ] && ok "crear claves en Email ya NO existe: 405 (solo listado)" || bad "POST keys devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' \
  -d '{"name":"Tienda Web","redirectUris":["http://localhost:9099/cb"]}')
KEY1=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/qa-send-body.json","utf8")).emailKey ?? "")' 2>/dev/null)
CID1=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/qa-send-body.json","utf8")).app?.clientId ?? "")' 2>/dev/null)
AID1=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/qa-send-body.json","utf8")).app?.id ?? "")' 2>/dev/null)
if [ "$CODE" = 200 ] && echo "$KEY1" | grep -qE '^atma_[A-Za-z0-9_-]{40,}$' && echo "$CID1" | grep -qE '^app_'; then
  ok "app registrada: client_id app_ + client_secret + emailKey atma_, UNA vez"
else
  bad "registrar app devolvió $CODE ($KEY1/$CID1)"
fi
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"name":"Tienda Web","redirectUris":["http://localhost:9099/cb"]}')
[ "$CODE" = 400 ] && ok "nombre duplicado: 400" || bad "duplicado devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"name":"Mala URI","redirectUris":["http://evil.example.com/cb"]}')
[ "$CODE" = 400 ] && ok "redirect_uri http FUERA de localhost: 400" || bad "mala URI devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"name":"Gestión Web Ñandú","redirectUris":["http://localhost:9099/cb"]}')
[ "$CODE" = 200 ] && ok "nombre con acentos y ñ aceptado" || bad "acentos devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"name":"CRM","redirectUris":["http://localhost:9099/cb"]}')
KEY2=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/qa-send-body.json","utf8")).emailKey ?? "")' 2>/dev/null)
AID3=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/qa-send-body.json","utf8")).app?.id ?? "")' 2>/dev/null)
[ "$CODE" = 200 ] && [ -n "$KEY2" ] && ok "tercera app creada (CRM)" || bad "CRM: $CODE"
CODE=$(HTTP "$BASE/api/admin/email/keys" -H "Cookie: $CK_O")
OUT=$(K1="$KEY1" node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-send-body.json","utf8"));const leak=JSON.stringify(j).includes(process.env.K1);const row=j.keys.find(k=>k.name==="Tienda Web");console.log([j.keys.length===3,!leak,row.keyPrefix.startsWith("atma_"),!!row.lastUsedAt===false].join("|"))')
[ "$OUT" = "true|true|true|true" ] && ok "listado: 3 claves, SIN la cruda, prefijo visible, sin uso" || bad "listado: $OUT"
HASH=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.emailAppKey.findFirst({where:{name:"Tienda Web"}}).then(r=>console.log(r.keyHash)).finally(()=>p.$disconnect())')
K1HASH=$(K1="$KEY1" node -e 'console.log(require("crypto").createHash("sha256").update(process.env.K1).digest("hex"))')
[ "$HASH" = "$K1HASH" ] && echo "$HASH" | grep -qE '^[0-9a-f]{64}$' && ok "en BD solo vive el SHA-256 de la clave" || bad "keyHash inesperado"
# Aplicaciones y credenciales del email: SOLO el owner (un admin también 403)
ROLE "$PEON" admin >/dev/null && ok "peón promovido a admin" || bad "promoción admin"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -H "Cookie: $CK_P")
[ "$CODE" = 403 ] && ok "admin no ve Aplicaciones: 403" || bad "GET apps admin devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_P" -H 'Content-Type: application/json' -d '{"name":"Colada","redirectUris":["http://localhost:9099/cb"]}')
[ "$CODE" = 403 ] && ok "admin no registra apps: 403" || bad "POST apps admin devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_P" -H 'Content-Type: application/json' \
  -d "{\"provider\":\"resend\",\"values\":{\"apiKey\":\"colada-admin\",\"fromEmail\":\"$FROM_A\",\"fromName\":\"Atarama\"}}")
[ "$CODE" = 403 ] && ok "admin NO escribe credenciales de email (owner-only)" || bad "PUT email admin devolvió $CODE"
ROLE "$PEON" user >/dev/null && ok "peón devuelto a user" || bad "democión a user"
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X DELETE -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"id\":\"$AID3\"}")
[ "$CODE" = 200 ] && ok "app CRM revocada (y su clave email con ella)" || bad "DELETE CRM devolvió $CODE"

echo "== 3. Endpoint de apps: autenticación =="
CODE=$(HTTP "$BASE/api/email/send" -X POST -H 'Content-Type: application/json' -d '{}')
[ "$CODE" = 401 ] && ok "sin Authorization: 401" || bad "sin clave devolvió $CODE"
MSG1=$(cat /tmp/qa-send-body.json)
CODE=$(APP "atma_basuradeprueba1234567890abcdefghijkl" -X POST -H 'Content-Type: application/json' -d '{}')
[ "$CODE" = 401 ] && [ "$(cat /tmp/qa-send-body.json)" = "$MSG1" ] && ok "clave desconocida: mismo 401 (sin pistas)" || bad "clave basura: $CODE"
CODE=$(APP "$KEY2" -X POST -H 'Content-Type: application/json' -d '{}')
[ "$CODE" = 401 ] && [ "$(cat /tmp/qa-send-body.json)" = "$MSG1" ] && ok "clave REVOCADA: mismo 401" || bad "clave revocada: $CODE"
# RFC 7235: el esquema es case-insensitive → autentica y llega al proveedor
# (key falsa → 502); si fuese case-sensitive daría 401.
CODE=$(curl -s -o /tmp/qa-send-body.json -w '%{http_code}' -H "X-Forwarded-For: 10.8.77.7" \
  -H "authorization: bearer $KEY1" -X POST -H 'Content-Type: application/json' \
  -d '{"to":"a@b.co","subject":"x","text":"hola"}' "$BASE/api/email/send")
[ "$CODE" = 502 ] && ok "esquema 'bearer' en minúsculas autentica (RFC 7235)" || bad "bearer minúsculas: $CODE"

echo "== 4. Endpoint de apps: cuerpo estricto (con clave válida) =="
P() { APP "$KEY1" -X POST -H 'Content-Type: application/json' -d "$1" >/dev/null; }
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d '{}')
[ "$CODE" = 400 ] && ok "sin to/subject/cuerpo: 400" || bad "cuerpo vacío devolvió $CODE"
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d '{"to":"no-es-correo","subject":"x","text":"hola"}')
[ "$CODE" = 400 ] && ok "to inválido: 400" || bad "to inválido devolvió $CODE"
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d "{\"to\":[$(seq -s, 1 26 | sed 's/[0-9]*/"destino@qa.dev"/g')],\"subject\":\"x\",\"text\":\"hola\"}")
[ "$CODE" = 400 ] && ok "26 destinos: 400 (máx. 25)" || bad "26 destinos devolvió $CODE"
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d '{"to":"a@b.co","subject":"","text":"hola"}')
[ "$CODE" = 400 ] && ok "asunto vacío: 400" || bad "asunto vacío devolvió $CODE"
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d '{"to":"a@b.co","subject":"     ","text":"hola"}')
[ "$CODE" = 400 ] && ok "asunto en blanco (solo espacios): 400" || bad "asunto blanco devolvió $CODE"
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d '{"to":"a@b.co","subject":"x"}')
[ "$CODE" = 400 ] && ok "sin text ni html: 400" || bad "sin cuerpo devolvió $CODE"
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d '{"to":"a@b.co","subject":"x","text":"hola","from":"falso@grupo.dev"}')
[ "$CODE" = 400 ] && ok "campo 'from' desconocido: 400 (nadie suplanta al remitente)" || bad "from devolvió $CODE"
BIG=$(node -e 'console.log("x".repeat(61000))')
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d "{\"to\":\"a@b.co\",\"subject\":\"x\",\"html\":\"$BIG\"}")
[ "$CODE" = 400 ] && ok "html > 60 KB: 400" || bad "html grande devolvió $CODE"
HUGE=$(node -e 'process.stdout.write(JSON.stringify({to:"a@b.co",subject:"x",text:"x".repeat(131072)}))' > /tmp/qa-huge.json; cat /dev/null)
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' --data-binary @/tmp/qa-huge.json)
[ "$CODE" = 413 ] && ok "cuerpo > 128 KB: 413" || bad "cuerpo enorme devolvió $CODE"

echo "== 5. Envío real: la petición llega AL PROVEEDOR (key falsa → rechazo limpio) =="
CODE=$(APP "$KEY1" -X POST -H 'Content-Type: application/json' -d '{"to":"cliente@app.com","subject":"Hola del grupo","text":"Cuerpo de prueba."}')
OUT=$(K="$KEY_RESEND" node -e 'const b=require("fs").readFileSync("/tmp/qa-send-body.json","utf8");console.log([b.includes("Resend"),b.includes(process.env.K)?"secreto":"limpio"].join("|"))')
[ "$CODE" = 502 ] && [ "$(echo "$OUT" | cut -d'|' -f2)" = "limpio" ] && ok "502 con error del proveedor, SIN filtrar la API key" || bad "envío real: $CODE / $OUT"

echo "== 6. Límite por clave: 20/min =="
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"name":"RateTest","redirectUris":["http://localhost:9099/cb"]}')
KEY3=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/qa-send-body.json","utf8")).emailKey ?? "")' 2>/dev/null)
[ "$CODE" = 200 ] && [ -n "$KEY3" ] && ok "app RateTest creada (con su clave)" || bad "RateTest: $CODE"
for i in $(seq 1 20); do
  curl -s -o /dev/null -w '' -H "X-Forwarded-For: 10.8.99.1" -H "Authorization: Bearer $KEY3" \
    -X POST -H 'Content-Type: application/json' -d '{"to":"mala","subject":"x","text":"x"}' "$BASE/api/email/send"
done
# La 21ª petición en la ventana: 429 + Retry-After (cabeceras de la MISMA POST).
curl -s -D /tmp/qa-headers.txt -o /dev/null -H "X-Forwarded-For: 10.8.99.1" \
  -H "Authorization: Bearer $KEY3" -X POST -H 'Content-Type: application/json' \
  -d '{"to":"a@b.co","subject":"x","text":"x"}' "$BASE/api/email/send"
CODE=$(head -1 /tmp/qa-headers.txt | grep -oE '[0-9]{3}')
RETRY=$(grep -i '^retry-after' /tmp/qa-headers.txt)
[ "$CODE" = 429 ] && echo "$RETRY" | grep -qE '[0-9]+' && ok "la 21ª petición en un minuto: 429 con Retry-After" || bad "límite: $CODE / $RETRY"

echo "== 7. Envío manual de Admin · Email =="
CODE=$(HTTP "$BASE/api/admin/email/send" -X POST -H 'Content-Type: application/json' -d '{"to":"a@b.co","subject":"x","text":"x"}')
[ "$CODE" = 401 ] && ok "manual sin sesión: 401" || bad "manual sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email/send" -X POST -H "Cookie: $CK_P" -H 'Content-Type: application/json' -d '{"to":"a@b.co","subject":"x","text":"x"}')
[ "$CODE" = 403 ] && ok "manual peón: 403" || bad "manual peón devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email/send" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"to":"no-es-correo","subject":"x","text":"x"}')
[ "$CODE" = 400 ] && ok "manual to inválido: 400" || bad "manual inválido devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email/send" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"to":"jefe@atarama.dev","subject":"Prueba manual","text":"Hola."}')
OUT=$(node -e 'const b=require("fs").readFileSync("/tmp/qa-send-body.json","utf8");console.log(b.includes("Resend")?"proveedor":"otro")')
[ "$CODE" = 502 ] && [ "$OUT" = "proveedor" ] && ok "manual llega al proveedor (502 con key falsa)" || bad "manual real: $CODE / $OUT"

echo "== 8. Auditoría en el historial =="
AUD=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();Promise.all([p.activityLog.count({where:{type:"email_send",userId:{not:null}}}),p.activityLog.count({where:{type:"email_send",userId:null}}),p.activityLog.count({where:{type:"oidc_app"}})]).then(([a,b,c])=>console.log([a>0,b>0,c>0].join("|"))).finally(()=>p.$disconnect())')
[ "$AUD" = "true|true|true" ] && ok "email_send (manual Y de apps, sin userId) y oidc_app registrados" || bad "auditoría: $AUD"

echo "== 9. Navegador: Email read-only + Aplicaciones con registro =="
agent-browser open "$BASE" >/dev/null 2>&1
agent-browser cookies clear >/dev/null 2>&1
agent-browser open "$BASE" >/dev/null 2>&1
sleep 2
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 10000 >/dev/null 2>&1
agent-browser find label "Username" fill "$OWNER" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$QA_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1 && ok "login del owner" || bad "no entró: $(agent-browser get url)"
# Email: el listado de claves queda read-only (sin "Generar clave").
agent-browser open "$BASE/panel/admin/email" >/dev/null 2>&1
agent-browser wait --text "Claves de envío de las apps" --timeout 10000 >/dev/null 2>&1 && ok "listado de claves visible" || bad "sin listado de claves"
agent-browser wait --text "Tienda Web" --timeout 10000 >/dev/null 2>&1 && ok "la clave de la app registrada se lista (solo prefijo)" || bad "fila Tienda Web no aparece"
N=$(agent-browser get text 'button:has-text("Generar clave")' 2>/dev/null | head -1)
[ -z "$N" ] && ok "el botón 'Generar clave' ya no existe en Email" || bad "aún hay botón Generar clave"
# Aplicaciones: registrar una app completa desde la UI.
agent-browser open "$BASE/panel/admin/aplicaciones" >/dev/null 2>&1
agent-browser wait --text "Registrar app" --timeout 10000 >/dev/null 2>&1 && ok "sección Aplicaciones del owner visible" || bad "sin sección Aplicaciones"
agent-browser find role button click --name "Registrar app" >/dev/null 2>&1
agent-browser wait --text "Nombre de la app" --timeout 10000 >/dev/null 2>&1
agent-browser find label "Nombre de la app" fill "Web QA" >/dev/null 2>&1
agent-browser find label "URLs de retorno" fill "http://localhost:9099/callback" >/dev/null 2>&1
agent-browser screenshot qa-shots/email-04-registro.png >/dev/null 2>&1
agent-browser find role button click --name "Registrar y generar claves" >/dev/null 2>&1
agent-browser wait --text "UNA sola vez" --timeout 10000 >/dev/null 2>&1 && ok "los 3 secretos se muestran una sola vez" || bad "sin pantalla de secretos"
N=$(agent-browser get count 'code' 2>/dev/null | tr -dc '0-9')
[ "$N" -ge 3 ] && ok "client_id, secreto y clave email visibles con botón de copiar" || bad "sin los 3 secretos ($N)"
agent-browser find role button click --name "Ya los guardé" >/dev/null 2>&1
agent-browser wait --text "Web QA" --timeout 10000 >/dev/null 2>&1 && ok "la app queda listada" || bad "fila Web QA no aparece"
agent-browser screenshot qa-shots/email-05-aplicaciones.png >/dev/null 2>&1
# Envío manual: sin cambios (owner).
agent-browser open "$BASE/panel/admin/email" >/dev/null 2>&1
agent-browser wait --text "Claves de envío de las apps" --timeout 10000 >/dev/null 2>&1
agent-browser find role button click --name "Enviar mensaje" >/dev/null 2>&1
agent-browser wait --text "Destinatario" --timeout 10000 >/dev/null 2>&1
# El texto del modal aparece con el SSR, pero el CONTROL React nace al
# hidratarse: si se llena antes, la hidratación lo deja vacío (hallazgo de la
# v5.3). Se llena, se deja ganar a la hidratación y se vuelve a llenar.
agent-browser find label "Destinatario" fill "jefe@atarama.dev" >/dev/null 2>&1
agent-browser find label "Asunto" fill "Prueba del navegador" >/dev/null 2>&1
agent-browser find label "Mensaje" fill "Hola desde QA." >/dev/null 2>&1
sleep 2
agent-browser find label "Destinatario" fill "jefe@atarama.dev" >/dev/null 2>&1
agent-browser find label "Asunto" fill "Prueba del navegador" >/dev/null 2>&1
agent-browser find label "Mensaje" fill "Hola desde QA." >/dev/null 2>&1
agent-browser screenshot qa-shots/email-06-envio.png >/dev/null 2>&1
agent-browser find role button click --name "Enviar" >/dev/null 2>&1
# El resultado real del proveedor aterriza como párrafo de error en el modal
# ("Resend respondió 401…" o "Fallo de red o del proveedor:…"). El subtítulo
# del modal también contiene "Resend", así que esperamos ese texto aquí.
R1=$(agent-browser wait --text "respondió" --timeout 20000 >/dev/null 2>&1 && echo 1 || true)
R2=""
[ -z "$R1" ] && R2=$(agent-browser wait --text "Fallo de red" --timeout 5000 >/dev/null 2>&1 && echo 1 || true)
[ -n "$R1$R2" ] && ok "el envío manual muestra el resultado real del proveedor" || bad "sin resultado visible del proveedor"
agent-browser screenshot qa-shots/email-07-resultado.png >/dev/null 2>&1

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
