#!/usr/bin/env bash
# QA E2E — Admin · Email: configuración de los servicios de envío (Resend,
# Brevo, SMTP genérico). Permisos (owner/admin sí, soporte/usuario no), cifrado
# de los secretos en BD (nunca en claro ni en las respuestas), activación
# exclusiva, fusión "secreto vacío = sin cambios", borrado, historial y
# navegador (tiles + modal + badge). TODO en UNA llamada: el sandbox mata
# procesos entre llamadas.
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
ADMIN="qaadm$STAMP"
SUPPORT="qasup$STAMP"
PEON="qapeon$STAMP"

KEY_RESEND="re_QAtest$(date +%s)abcdefGHIJKLMNOP"
KEY_BREVO="xkeysib-0123456789abcdefQAtest$(date +%s)"
FROM_A="qa$STAMP@atarama.dev"
FROM_B="otro$STAMP@atarama.dev"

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

# Suite idempotente: la tabla EmailConfig empieza limpia cada ejecución.
CLEAN=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.emailConfig.deleteMany({}).then(()=>console.log("ok")).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
[ "$CLEAN" = "ok" ] && ok "EmailConfig limpia al empezar" || bad "no se pudo limpiar EmailConfig"

# cookie(username): registra y entra; devuelve la cookie de sesión.
# Cada llamada viaja con una X-Forwarded-For propia: el login está limitado a
# 10/5 min por IP y así los pasos por curl no agotan el bucket del navegador
# (que comparte la IP real 127.0.0.1).
REG() {
  local XFF="10.7.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $XFF" \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(e=>{console.log(e.message);process.exit(1)}).finally(()=>p.$disconnect())'; }
LOGIN() { local XFF="10.7.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"; curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$2\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1; }
# HTTP: cada curl viaja con una X-Forwarded-For propia (los buckets anti abuso).
HTTP() { local XFF="10.7.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"; curl -s -o /tmp/qa-email-body.json -w '%{http_code}' -H "X-Forwarded-For: $XFF" "${@:2}" "$1"; }

echo "== 1. Cuentas de prueba (owner, admin, soporte y peón) =="
CK_O=$(REG "$OWNER") && [ -n "$CK_O" ] && ok "owner registrado y con sesión" || { bad "sin cookie owner"; exit 1; }
ROLE "$OWNER" owner >/dev/null && ok "promovido a owner" || bad "promoción owner"
CK_A=$(REG "$ADMIN"); ROLE "$ADMIN" admin >/dev/null && ok "admin registrado y promovido" || bad "promoción admin"
CK_S=$(REG "$SUPPORT"); ROLE "$SUPPORT" support >/dev/null && ok "soporte registrado y promovido" || bad "promoción soporte"
CK_P=$(REG "$PEON") && [ -n "$CK_P" ] && ok "peón registrado (cuenta user)" || bad "sin cookie peón"

echo "== 2. Permisos: solo owner/admin tocan el Email =="
CODE=$(HTTP "$BASE/api/admin/email" -H 'Accept: application/json')
[ "$CODE" = 401 ] && ok "sin sesión: 401" || bad "GET sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -H "Cookie: $CK_P")
[ "$CODE" = 403 ] && ok "el peón (user): 403" || bad "GET peón devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -H "Cookie: $CK_S")
[ "$CODE" = 403 ] && ok "el soporte: 403 (no configura infraestructura)" || bad "GET soporte devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -H "Cookie: $CK_A")
[ "$CODE" = 200 ] && ok "el admin: 200" || bad "GET admin devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_P" -H 'Content-Type: application/json' -d '{"provider":"resend","values":{"apiKey":"re_x1234567890abc"}}')
[ "$CODE" = 403 ] && ok "el peón NO puede guardar: 403" || bad "PUT peón devolvió $CODE"

echo "== 3. Estado inicial: tres proveedores, ninguno configurado =="
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
OUT=$(node -e 'const j=JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8"));const p=j.providers;console.log([p.length,[...p].every(x=>!x.configured&&!x.active),[...p].map(x=>x.id).join(",")].join("|"))')
N=$(echo "$OUT" | cut -d'|' -f1,2); IDS=$(echo "$OUT" | cut -d'|' -f3)
[ "$N" = "3|true" ] && ok "3 proveedores sin configurar" || bad "estado inicial: $OUT"
[ "$IDS" = "resend,brevo,smtp" ] && ok "orden de las tarjetas: Resend, Brevo, SMTP" || bad "orden de proveedores: $IDS"

echo "== 4. Guardar Resend: validación y cifrado =="
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"provider\":\"resend\",\"values\":{\"fromEmail\":\"$FROM_A\",\"fromName\":\"Atarama\"}}")
[ "$CODE" = 400 ] && ok "sin API key: 400" || bad "PUT sin apiKey devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"provider\":\"resend\",\"values\":{\"apiKey\":\"MALA-KEY-12345678\",\"fromEmail\":\"$FROM_A\"}}")
[ "$CODE" = 400 ] && ok "API key sin prefijo re_: 400" || bad "PUT apiKey mala devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"provider\":\"resend\",\"values\":{\"apiKey\":\"$KEY_RESEND\",\"fromEmail\":\"$FROM_A\",\"fromName\":\"Atarama\"}}")
[ "$CODE" = 200 ] && ok "Resend guardado: 200" || { bad "PUT resend devolvió $CODE"; cat /tmp/qa-email-body.json; }
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
OUT=$(K="$KEY_RESEND" F="$FROM_A" node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8")).providers.find(p=>p.id==="resend");console.log([r.configured,r.summary.includes("re_")&&r.summary.includes("••••"),r.summary.includes(process.env.F),JSON.stringify(r.values).includes(process.env.K)].join("|"))')
[ "$(echo "$OUT" | cut -d'|' -f1,2,3)" = "true|true|true" ] && ok "GET muestra resumen enmascarado con el remitente" || bad "estado GET: $OUT"
[ "$(echo "$OUT" | cut -d'|' -f4)" = "false" ] && ok "la API key NUNCA vuelve en la respuesta" || bad "¡la key salió en el GET!"
PLAIN=$(K="$KEY_RESEND" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.emailConfig.findMany().then(rs=>{console.log(rs.map(r=>r.dataEnc).join("||").includes(process.env.K)?"claro":"cifrado")}).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
SEALED=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.emailConfig.findMany({where:{provider:"resend"}}).then(rs=>console.log(rs[0]&&rs[0].dataEnc.startsWith("v1:")?"v1":"no")).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
[ "$PLAIN" = "cifrado" ] && [ "$SEALED" = "v1" ] && ok "en BD está cifrado (v1:, nada en claro)" || bad "cifrado BD: $PLAIN/$SEALED"

echo "== 5. Activación exclusiva: solo UN servicio envía =="
CODE=$(HTTP "$BASE/api/admin/email" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"provider":"smtp"}')
[ "$CODE" = 400 ] && ok "activar sin configuración: 400" || bad "POST smtp sin config devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"provider\":\"brevo\",\"values\":{\"apiKey\":\"$KEY_BREVO\",\"fromEmail\":\"$FROM_B\"}}")
[ "$CODE" = 200 ] && ok "Brevo guardado" || bad "PUT brevo devolvió $CODE"
HTTP "$BASE/api/admin/email" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"provider":"resend"}' >/dev/null
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
OUT=$(node -e 'const p=JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8")).providers;console.log(p.find(x=>x.id==="resend").active+"|"+p.find(x=>x.id==="brevo").active)')
[ "$OUT" = "true|false" ] && ok "Resend activo" || bad "tras activar Resend: $OUT"
HTTP "$BASE/api/admin/email" -X POST -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"provider":"brevo"}' >/dev/null
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
OUT=$(node -e 'const p=JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8")).providers;console.log(p.find(x=>x.id==="resend").active+"|"+p.find(x=>x.id==="brevo").active)')
[ "$OUT" = "false|true" ] && ok "activar Brevo apaga a Resend (exclusivo)" || bad "exclusividad: $OUT"

echo "== 6. Fusión: API key vacía = conservar la guardada =="
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
MASK_ANTES=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8")).providers.find(p=>p.id==="resend").summary.split(" ")[0])')
CODE=$(HTTP "$BASE/api/admin/email" -X PUT -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"provider\":\"resend\",\"values\":{\"apiKey\":\"\",\"fromEmail\":\"$FROM_B\",\"fromName\":\"Atarama Grupo\"}}")
[ "$CODE" = 200 ] && ok "guardado con key vacía: 200" || bad "PUT fusión devolvió $CODE"
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
OUT=$(MASK="$MASK_ANTES" F="$FROM_B" node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8")).providers.find(p=>p.id==="resend");console.log([r.summary.split(" ")[0]===process.env.MASK,r.values.fromEmail===process.env.F,r.values.fromName==="Atarama Grupo"].join("|"))')
[ "$OUT" = "true|true|true" ] && ok "misma key enmascarada + fromEmail/fromName actualizados" || bad "fusión: $OUT"

echo "== 7. Borrar configuración =="
CODE=$(HTTP "$BASE/api/admin/email" -X DELETE -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"provider":"resend"}')
[ "$CODE" = 200 ] && ok "DELETE resend: 200" || bad "DELETE resend devolvió $CODE"
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
OUT=$(node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8")).providers.find(p=>p.id==="resend");console.log(r.configured+"|"+r.active)')
[ "$OUT" = "false|false" ] && ok "Resend vuelve a estar sin configurar" || bad "estado tras DELETE: $OUT"
CODE=$(HTTP "$BASE/api/admin/email" -X DELETE -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"provider":"smtp"}')
[ "$CODE" = 404 ] && ok "DELETE sin configuración: 404" || bad "DELETE smtp vacío devolvió $CODE"

echo "== 8. Historial: los cambios de email quedan registrados =="
OUT=$(curl -s -H "Cookie: $CK_O" "$BASE/api/auth/activity?pageSize=50" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{console.log(JSON.parse(d).events.some(e=>e.type==="email_config")?"registrado":"falta")})')
[ "$OUT" = "registrado" ] && ok "email_config en el historial del owner" || bad "historial sin email_config"

echo "== 9. Navegador: tiles, modal y badge =="
agent-browser open "$BASE" >/dev/null 2>&1
agent-browser cookies clear >/dev/null 2>&1
agent-browser open "$BASE" >/dev/null 2>&1
sleep 2
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 10000 >/dev/null 2>&1
agent-browser find label "Username" fill "$OWNER" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$QA_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1 && ok "login del owner en el navegador" || bad "no entró: $(agent-browser get url)"
N=$(agent-browser get count 'a[href="/panel/admin/email"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "1" ] && ok "la barra lateral del owner muestra Email" || bad "enlaces Email en sidebar: $N"
agent-browser open "$BASE/panel/admin/email" >/dev/null 2>&1
agent-browser wait --text "Resend" --timeout 10000 >/dev/null 2>&1 && ok "las tarjetas de proveedores cargan" || bad "sin tarjetas"
agent-browser screenshot qa-shots/email-01-tiles.png >/dev/null 2>&1
agent-browser find first ".grid button" click >/dev/null 2>&1
agent-browser wait --text "API key" --timeout 10000 >/dev/null 2>&1 && ok "el click en la flecha abre el modal de variables" || bad "el modal no abrió"
agent-browser find label "API key" fill "$KEY_RESEND" >/dev/null 2>&1
agent-browser find label "Correo del remitente" fill "$FROM_A" >/dev/null 2>&1
agent-browser find label "Nombre del remitente" fill "Atarama" >/dev/null 2>&1
agent-browser screenshot qa-shots/email-02-modal.png >/dev/null 2>&1
agent-browser find role button click --name "Guardar" >/dev/null 2>&1
agent-browser wait --text "Configuración guardada" --timeout 10000 >/dev/null 2>&1 && ok "guardado con toast de confirmación" || bad "el guardado falló"
sleep 1
# El modal se cierra al guardar: se reabre para pulsar Activar (exclusivo).
agent-browser find first ".grid button" click >/dev/null 2>&1
agent-browser wait --text "Activar" --timeout 10000 >/dev/null 2>&1
agent-browser find role button click --name "Activar" >/dev/null 2>&1
agent-browser wait --text "Servicio activado" --timeout 10000 >/dev/null 2>&1 && ok "activado con toast" || bad "la activación falló"
sleep 1
agent-browser open "$BASE/panel/admin/email" >/dev/null 2>&1
agent-browser wait --text "Activo" --timeout 10000 >/dev/null 2>&1 && ok "el tile muestra el badge Activo" || bad "sin badge Activo"
HTTP "$BASE/api/admin/email" -H "Cookie: $CK_O" >/dev/null
OUT=$(node -e 'const r=JSON.parse(require("fs").readFileSync("/tmp/qa-email-body.json","utf8")).providers.find(p=>p.id==="resend");console.log(r.configured+"|"+r.active)')
[ "$OUT" = "true|true" ] && ok "y en la API: Resend configurado y activo" || bad "estado tras navegador: $OUT"
agent-browser screenshot qa-shots/email-03-activo.png >/dev/null 2>&1

# El soporte no ve la pestaña ni entra por URL
agent-browser cookies clear >/dev/null 2>&1
agent-browser open "$BASE" >/dev/null 2>&1
sleep 1
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 10000 >/dev/null 2>&1
agent-browser find label "Username" fill "$SUPPORT" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$QA_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1
N=$(agent-browser get count 'a[href="/panel/admin/email"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "0" ] && ok "el soporte NO ve Email en su barra lateral" || bad "sidebar soporte con Email: $N"
agent-browser open "$BASE/panel/admin/email" >/dev/null 2>&1
sleep 2
URL=$(agent-browser get url 2>/dev/null)
case "$URL" in
  *admin/email*) bad "el soporte entró por URL a $URL" ;;
  *) ok "por URL al soporte lo devuelve al panel ($URL)" ;;
esac

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
