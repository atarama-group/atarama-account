#!/usr/bin/env bash
# QA E2E — perfil propio: datos visibles (correo) y foto en bytea
# (subir, servir, quitar) + Perfil en el navegador. TODO en UNA llamada:
# el sandbox mata procesos entre llamadas.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
mkdir -p qa-shots

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
USR="qausr$STAMP"
OTRO="qapus$STAMP"
EMAIL_U="usr$STAMP@qa.dev"
EMAIL_V="otro$STAMP@qa.dev"

echo "== 0. Postgres + servidor standalone (build reciente) =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh   # DATABASE_URL/AUTH_SECRET estables + repara standalone/.env
export DATABASE_URL AUTH_SECRET
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

REG() {
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
HTTP() { curl -s -o /tmp/qa-body.json -w '%{http_code}' "${@:2}" "$1"; }

# Imágenes de prueba: PNG y JPEG válidos de 1x1, un falso PNG (texto),
# un GIF prohibido y un PNG de 600 KB (se pasa del máximo).
node -e 'const fs=require("fs");
fs.writeFileSync("/tmp/qa-1px.png",Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==","base64"));
fs.writeFileSync("/tmp/qa-1px.jpg",Buffer.from("/9j/4AAQSkZJRgABAQEAYABgAAD/2wBDAAgGBgcGBQgHBwcJCQgKDBQNDAsLDBkSEw8UHRofHh0aHBwcJC4nICIsIxwcKDcpLDAxNDQ0Hyc5PTgyPC4zNDL/wAALCAABAAEBAREA/8QAFAABAAAAAAAAAAAAAAAAAAAACf/EABQQAQAAAAAAAAAAAAAAAAAAAAD/2gAIAQEAAD8AVN//2Q==","base64"));
fs.writeFileSync("/tmp/qa-fake.png",Buffer.from("esto-no-es-una-imagen-solo-texto"));
fs.writeFileSync("/tmp/qa.gif",Buffer.from("GIF89a01000000"));
fs.writeFileSync("/tmp/qa-big.png",Buffer.concat([Buffer.from([0x89,0x50,0x4e,0x47]),Buffer.alloc(600*1024)]));' && ok "imágenes de prueba creadas"

echo "== 1. Cuentas de prueba =="
CK=$(REG "$USR") && [ -n "$CK" ] && ok "usuario registrado y con sesión" || { bad "sin cookie del usuario"; exit 1; }
CK_V=$(REG "$OTRO") && [ -n "$CK_V" ] && ok "segunda cuenta registrada" || { bad "sin cookie de la otra cuenta"; exit 1; }

echo "== 2. PATCH /api/profile: permisos y validación =="
CODE=$(HTTP "$BASE/api/profile" -X PATCH -H 'Content-Type: application/json' -d '{"email":"x@y.dev"}')
[ "$CODE" = 401 ] && ok "sin sesión: 401" || bad "sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile" -X PATCH -H "Cookie: $CK" -H 'Content-Type: application/json' -d '{"cargo":"Soporte técnico"}')
[ "$CODE" = 400 ] && ok "el campo cargo ya no existe (400, nada que cambiar)" || { bad "cargo retirado devolvió $CODE"; cat /tmp/qa-body.json; }
CODE=$(HTTP "$BASE/api/profile" -X PATCH -H "Cookie: $CK" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_U\"}")
[ "$CODE" = 200 ] && ok "correo propio guardado: 200" || { bad "correo devolvió $CODE"; cat /tmp/qa-body.json; }
CODE=$(HTTP "$BASE/api/profile" -X PATCH -H "Cookie: $CK" -H 'Content-Type: application/json' -d '{"email":"no-es-correo"}')
[ "$CODE" = 400 ] && ok "correo mal formado: 400" || bad "correo inválido devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile" -X PATCH -H "Cookie: $CK_V" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_V\"}")
[ "$CODE" = 200 ] && ok "la otra cuenta toma su correo: 200" || bad "correo de la otra devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile" -X PATCH -H "Cookie: $CK" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_V\"}")
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 409 ] && [ "$FIELD" = "email" ] && ok "correo repetido con otra cuenta: 409 por campo" || bad "dup devolvió $CODE campo=$FIELD"

echo "== 3. Foto: subir, servir y quitar (bytea) =="
CODE=$(HTTP "$BASE/api/profile/photo")
[ "$CODE" = 401 ] && ok "GET foto sin sesión: 401" || bad "GET foto sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -H "Cookie: $CK")
[ "$CODE" = 404 ] && ok "GET foto sin subir: 404 (iniciales en la UI)" || bad "GET sin foto devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -X POST)
[ "$CODE" = 401 ] && ok "POST foto sin sesión: 401" || bad "POST sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -X POST -H "Cookie: $CK" -F "otro=campo")
[ "$CODE" = 400 ] && ok "POST sin archivo: 400" || bad "POST sin archivo devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -X POST -H "Cookie: $CK" -F "photo=@/tmp/qa-1px.png;type=image/png")
PNG_SIZE=$(stat -c %s /tmp/qa-1px.png)
[ "$CODE" = 200 ] && ok "PNG válido subido: 200" || { bad "subida PNG devolvió $CODE"; cat /tmp/qa-body.json; }
CT=$(curl -s -o /tmp/qa-photo.bin -w '%{content_type}' -H "Cookie: $CK" "$BASE/api/profile/photo")
GOT=$(stat -c %s /tmp/qa-photo.bin)
[ "$CT" = "image/png" ] && [ "$GOT" = "$PNG_SIZE" ] && ok "GET foto sirve los mismos bytes ($GOT B) con image/png" || bad "GET foto: $CT, $GOT B (esperaba $PNG_SIZE)"
CODE=$(HTTP "$BASE/api/profile/photo" -X POST -H "Cookie: $CK" -F "photo=@/tmp/qa-1px.jpg;type=image/jpeg")
[ "$CODE" = 200 ] && ok "reemplazo por JPEG: 200" || bad "reemplazo devolvió $CODE"
CT=$(curl -s -o /dev/null -w '%{content_type}' -H "Cookie: $CK" "$BASE/api/profile/photo")
[ "$CT" = "image/jpeg" ] && ok "GET foto ahora con image/jpeg (mime REAL, no el del cliente)" || bad "GET foto: $CT"
CODE=$(HTTP "$BASE/api/profile/photo" -X POST -H "Cookie: $CK" -F "photo=@/tmp/qa-fake.png;type=image/png")
[ "$CODE" = 415 ] && ok "falso PNG (texto) rechazado por sniffing: 415" || bad "falso PNG devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -X POST -H "Cookie: $CK" -F "photo=@/tmp/qa.gif;type=image/gif")
[ "$CODE" = 415 ] && ok "GIF no admitido: 415" || bad "GIF devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -X POST -H "Cookie: $CK" -F "photo=@/tmp/qa-big.png;type=image/png")
[ "$CODE" = 413 ] && ok "PNG de 600 KB supera el máximo: 413" || bad "grande devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -X DELETE -H "Cookie: $CK")
[ "$CODE" = 200 ] && ok "foto quitada: 200" || bad "DELETE devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -H "Cookie: $CK")
[ "$CODE" = 404 ] && ok "tras quitar, GET vuelve a 404" || bad "GET tras DELETE devolvió $CODE"
CODE=$(HTTP "$BASE/api/profile/photo" -X DELETE -H "Cookie: $CK")
[ "$CODE" = 404 ] && ok "quitar sin foto: 404" || bad "DELETE sin foto devolvió $CODE"

echo "== 4. Historial: los cambios quedan registrados =="
OUT=$(curl -s -H "Cookie: $CK" "$BASE/api/auth/activity" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);const t=j.events.map(e=>e.type);console.log(t.includes("profile_updated")?"registrado":"falta")})')
[ "$OUT" = "registrado" ] && ok "profile_updated en el historial de la cuenta" || bad "historial sin profile_updated"

echo "== 4b. Retención: el Historial solo guarda los últimos 7 días =="
EV=$(U="$USR" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.U},select:{id:true}});if(!u){console.log("");return;}const e=await p.activityLog.findFirst({where:{userId:u.id,type:"profile_updated"},orderBy:{createdAt:"desc"},select:{id:true}});console.log(e?e.id:"")})().catch(()=>console.log("")).finally(()=>p.$disconnect())')
[ -n "$EV" ] && ok "evento localizado para retrodatar" || bad "sin evento para la prueba"
BACK=$(EV="$EV" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.activityLog.update({where:{id:process.env.EV},data:{createdAt:new Date(Date.now()-8*24*60*60*1000)}}).then(()=>console.log("ok")).catch(()=>console.log("fallo")).finally(()=>p.$disconnect())')
[ "$BACK" = "ok" ] && ok "el evento retrodata a hace 8 días (directo en BD)" || bad "no se pudo retrodatar"
OUT=$(curl -s -H "Cookie: $CK" "$BASE/api/auth/activity?pageSize=50" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.events.some(e=>e.id===process.env.EV)?"sale":"fuera")})' EV="$EV")
[ "$OUT" = "fuera" ] && ok "el GET ya no sirve el evento de hace 8 días" || bad "el evento vencido sigue listándose"
# Entrada nueva (con XFF propia: no roba bucket del navegador) → purga global
XFFP="10.7.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -H "X-Forwarded-For: $XFFP" -d "{\"username\":\"$USR\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
OLD=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.activityLog.count({where:{createdAt:{lt:new Date(Date.now()-7*24*60*60*1000)}}}).then(n=>console.log(n)).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
[ "$OLD" = "0" ] && ok "un login purga TODA la BD: 0 eventos con más de 7 días" || bad "quedan $OLD eventos vencidos"
GONE=$(ID="$EV" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.activityLog.findUnique({where:{id:process.env.ID},select:{id:true}}).then(e=>console.log(e?"sigue":"null")).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
[ "$GONE" = "null" ] && ok "el evento retrodatado desapareció físicamente" || bad "la fila sigue en la BD"

echo "== 5. Navegador: Perfil en grid, correo visible y guardado =="
agent-browser open "$BASE" >/dev/null 2>&1
agent-browser cookies clear >/dev/null 2>&1
agent-browser open "$BASE" >/dev/null 2>&1
sleep 2
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 10000 >/dev/null 2>&1
agent-browser find label "Username" fill "$USR" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$QA_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1 && ok "login en el navegador" || bad "no entró: $(agent-browser get url)"
agent-browser wait --text "Datos de la cuenta" --timeout 10000 >/dev/null 2>&1 && ok "la tarjeta de datos carga en el Perfil" || bad "sin tarjeta de datos"
N=$(agent-browser get count 'input#profile-cargo' 2>/dev/null | tr -dc '0-9')
[ "$N" = "0" ] && ok "el campo Cargo ya no existe en el perfil" || bad "quedan $N inputs de cargo"
agent-browser find label "Correo" fill "panel$STAMP@qa.dev" >/dev/null 2>&1
agent-browser find role button click --name "Guardar datos" >/dev/null 2>&1
agent-browser wait --text "Datos actualizados" --timeout 10000 >/dev/null 2>&1 && ok "guardado con toast de confirmación" || bad "el guardado falló"
sleep 1
agent-browser get text body 2>/dev/null | rg -q "panel$STAMP@qa.dev" && ok "el correo aparece visible en la tarjeta de identidad" || bad "el correo no se ve en el perfil"
agent-browser screenshot qa-shots/panel-03-resumen.png >/dev/null 2>&1
agent-browser open "$BASE/panel/user/historial" >/dev/null 2>&1
agent-browser wait --text "últimos 7 días" --timeout 10000 >/dev/null 2>&1 && ok "la nota de retención (últimos 7 días) se ve en el Historial" || bad "sin nota de retención en el Historial"
agent-browser screenshot qa-shots/panel-06-historial.png >/dev/null 2>&1

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
