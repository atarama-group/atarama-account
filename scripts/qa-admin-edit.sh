#!/usr/bin/env bash
# QA E2E — rutas /panel + edición de usuarios y gestión de sesiones desde
# Admin · Usuarios (permisos owner/admin/support, unicidad, contraseñas,
# cierre de sesiones y navegador). TODO en UNA llamada: el sandbox mata
# procesos entre llamadas.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
mkdir -p qa-shots

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
NEW_PWD='Nv7$QwZx!9Rm&Tp4Lb8*'
STAMP=$(date +%s | tail -c 6)
ADMIN="qaadm$STAMP"
OWNER="qaown$STAMP"
PEON="qapeon$STAMP"
TARGET="qatgt$STAMP"
SUPPORT="qasup$STAMP"
FILL="qafill$STAMP"
EMAIL_ADM="adm$STAMP@qa.dev"
EMAIL_TGT="tgt$STAMP@qa.dev"

# Login por navegador con reintentos (la pestaña headless a veces queda
# wedged o el Enter cae antes de tiempo): 3 intentos con navegación fresca.
# Definida AQUÍ porque esta suite es autosuficiente y no importa qa-env.sh.
ui_login() {
  local U="$1" P="$2" i
  agent-browser cookies clear >/dev/null 2>&1
  for i in 1 2 3; do
    agent-browser close >/dev/null 2>&1   # reinicia el demonio: open solo no recupera pestañas wedged
    agent-browser open "$BASE" >/dev/null 2>&1
    agent-browser find role button click --name "Aceptar" >/dev/null 2>&1 || true   # el banner de cookies reaparece tras cookies clear: hay que aceptarlo ANTES de Entrar
    agent-browser find role button click --name "Entrar" >/dev/null 2>&1
    agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1   # el modal debe estar abierto E HIDRATADO antes de llenar (en dev, React tarda)
    agent-browser find label "Username" fill "$U" >/dev/null 2>&1
    agent-browser find label "Contraseña" fill "$P" >/dev/null 2>&1
    agent-browser press Enter >/dev/null 2>&1
    agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

echo "== 0. Postgres + servidor standalone (build reciente) =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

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
UIDOF() { U="$1" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findUnique({where:{username:process.env.U},select:{id:true}}).then(u=>console.log(u?u.id:"")).catch(()=>console.log("")).finally(()=>p.$disconnect())'; }
ROLEOF() { U="$1" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findUnique({where:{username:process.env.U},select:{role:true}}).then(u=>console.log(u?u.role:"?")).catch(()=>console.log("?")).finally(()=>p.$disconnect())'; }
SUSOF() { U="$1" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findUnique({where:{username:process.env.U},select:{suspendedAt:true}}).then(u=>console.log(u&&u.suspendedAt?"marca":"null")).catch(()=>console.log("?")).finally(()=>p.$disconnect())'; }
LOGIN() { local XFF="10.7.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"; curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -H "X-Forwarded-For: $XFF" -d "{\"username\":\"$1\",\"password\":\"$2\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1; }
# HTTP: cada curl viaja con una X-Forwarded-For propia. Sin ella, los ~35 PATCH
# de la suite agotarían el límite de 30/min del bucket 127.0.0.1 (y el PATCH
# del navegador recibiría 429). Las pruebas de límite explícitas no viven aquí.
HTTP() { local XFF="10.7.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"; curl -s -o /tmp/qa-body.json -w '%{http_code}' -H "X-Forwarded-For: $XFF" "${@:2}" "$1"; }

echo "== 1. Cuentas de prueba (admin, owner, peón, soporte y objetivo) =="
CK_A=$(REG "$ADMIN") && [ -n "$CK_A" ] && ok "admin registrado y con sesión" || { bad "sin cookie admin"; exit 1; }
ROLE "$ADMIN" admin >/dev/null && ok "promovido a admin" || bad "promoción admin"
CK_O=$(REG "$OWNER") && [ -n "$CK_O" ] && ok "owner registrado y con sesión" || { bad "sin cookie owner"; exit 1; }
ROLE "$OWNER" owner >/dev/null && ok "promovido a owner" || bad "promoción owner"
CK_P=$(REG "$PEON") && [ -n "$CK_P" ] && ok "peón registrado" || { bad "sin cookie peón"; exit 1; }
CK_T=$(REG "$TARGET") && [ -n "$CK_T" ] && ok "cuenta objetivo registrada" || { bad "sin cookie objetivo"; exit 1; }
CK_S=$(REG "$SUPPORT") && [ -n "$CK_S" ] && ok "soporte registrado" || { bad "sin cookie soporte"; exit 1; }
ROLE "$SUPPORT" support >/dev/null && ok "promovido a soporte" || bad "promoción soporte"
node scripts/qa-insert-users.mjs "$FILL" 17 >/dev/null 2>&1 && ok "17 cuentas de relleno (la página 1 queda llena)" || bad "relleno no insertado"

ID_A=$(UIDOF "$ADMIN")
ID_O=$(UIDOF "$OWNER")
ID_P=$(UIDOF "$PEON")
ID_T=$(UIDOF "$TARGET")
ID_S=$(UIDOF "$SUPPORT")

echo "== 2. GET /api/admin/users: permisos y canEdit por fila =="
CODE=$(HTTP "$BASE/api/admin/users")
[ "$CODE" = 401 ] && ok "sin sesión: 401" || bad "sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users" -H "Cookie: $CK_P")
[ "$CODE" = 403 ] && ok "cuenta user: 403" || bad "user devolvió $CODE"
OUT=$(curl -s -H "Cookie: $CK_S" "$BASE/api/admin/users" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.users.every(u=>u.canEdit===false)?"solo":"ve")})')
[ "$OUT" = "solo" ] && ok "el soporte ve la tabla sin botones (canEdit=false en todas)" || bad "soporte con canEdit: $OUT"
OUT=$(curl -s -H "Cookie: $CK_A" "$BASE/api/admin/users?pageSize=50" | O="$OWNER" T="$TARGET" node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);const o=j.users.find(u=>u.username===process.env.O),t=j.users.find(u=>u.username===process.env.T);console.log([o?o.canEdit:"?",t?t.canEdit:"?"].join("|"))})')
IFS='|' read -r CE_O CE_T <<< "$OUT"
[ "$CE_O" = "false" ] && ok "un admin NO puede editar a un owner (canEdit=false)" || bad "admin→owner canEdit=$CE_O"
[ "$CE_T" = "true" ] && ok "un admin SÍ puede editar cuentas normales (canEdit=true)" || bad "admin→target canEdit=$CE_T"
OUT=$(curl -s -H "Cookie: $CK_O" "$BASE/api/admin/users?pageSize=50" | O="$OWNER" A="$ADMIN" node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);const o=j.users.find(u=>u.username===process.env.O),a=j.users.find(u=>u.username===process.env.A),ll=[o,a].every(u=>u&&u.lastLoginAt);console.log([o?o.canEdit:"?",a?a.canEdit:"?",ll].join("|"))})')
IFS='|' read -r CEOO CEA LL <<< "$OUT"
[ "$CEOO" = "true" ] && ok "un owner SÍ puede editar a otro owner (canEdit=true)" || bad "owner→owner canEdit=$CEOO"
[ "$CEA" = "true" ] && ok "un owner SÍ puede editar a un admin (canEdit=true)" || bad "owner→admin canEdit=$CEA"
[ "$LL" = "true" ] && ok "lastLoginAt sellado en el registro (última conexión real)" || bad "lastLoginAt sin sello"

echo "== 3. PATCH: permisos por rol =="
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H 'Content-Type: application/json' -d '{"email":"x@y.dev"}')
[ "$CODE" = 401 ] && ok "PATCH sin sesión: 401" || bad "PATCH sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_P" -H 'Content-Type: application/json' -d '{"email":"x@y.dev"}')
[ "$CODE" = 403 ] && ok "el peón (user) no puede editar: 403" || bad "peón PATCH devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_S" -H 'Content-Type: application/json' -d '{"email":"x@y.dev"}')
[ "$CODE" = 403 ] && ok "el soporte tampoco puede editar: 403" || bad "soporte PATCH devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_O" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"email":"x@y.dev"}')
[ "$CODE" = 403 ] && ok "el admin NO puede editar a un owner: 403" || bad "admin→owner devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_A" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_ADM\"}")
[ "$CODE" = 200 ] && ok "el owner SÍ edita a un admin (correo puesto): 200" || { bad "owner→admin devolvió $CODE"; cat /tmp/qa-body.json; }

echo "== 4. PATCH: unicidad y validación =="
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"username\":\"$ADMIN\"}")
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 409 ] && [ "$FIELD" = "username" ] && ok "username repetido: 409 con campo" || bad "dup username devolvió $CODE campo=$FIELD"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"username":"admin"}')
[ "$CODE" = 409 ] && ok "username reservado: 409" || bad "reservado devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_ADM\"}")
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 409 ] && [ "$FIELD" = "email" ] && ok "correo repetido en otra cuenta: 409 con campo" || bad "dup email devolvió $CODE campo=$FIELD"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"email":"no-es-un-correo"}')
[ "$CODE" = 400 ] && ok "correo mal formado: 400" || bad "correo inválido devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{}')
[ "$CODE" = 400 ] && ok "sin cambios que aplicar: 400" || bad "cuerpo vacío devolvió $CODE"

echo "== 5. PATCH: cambios reales (username, correo y contraseña) =="
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"username\":\"${TARGET}2\",\"email\":\"$EMAIL_TGT\"}")
[ "$CODE" = 200 ] && ok "username + correo cambiados: 200" || { bad "cambio real devolvió $CODE"; cat /tmp/qa-body.json; }
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"email":""}')
[ "$CODE" = 200 ] && ok "correo vacío lo quita de la cuenta: 200" || bad "limpiar email devolvió $CODE"
EMAIL_GONE=$(I="$ID_T" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findUnique({where:{id:process.env.I},select:{email:true}}).then(u=>console.log(u.email===null?"null":"esta")).finally(()=>p.$disconnect())')
[ "$EMAIL_GONE" = "null" ] && ok "la cuenta queda sin correo en la BD" || bad "email en BD: $EMAIL_GONE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_P" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"password\":\"$NEW_PWD\",\"acepta_terminos\":true}")
CLOSED=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.closedSessions??0)')
[ "$CODE" = 200 ] && [ "$CLOSED" -ge 1 ] && ok "contraseña puesta por el admin: 200 con $CLOSED sesión(es) cerradas" || { bad "PATCH password devolvió $CODE cerradas=$CLOSED"; cat /tmp/qa-body.json; }
CODE=$(HTTP "$BASE/api/auth/me" -H "Cookie: $CK_P")
[ "$CODE" = 401 ] && ok "la sesión vieja del peón quedó revocada (401)" || bad "me del peón tras cambio devolvió $CODE"
CK_P2=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$PEON\",\"password\":\"$NEW_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_P2" ] && ok "el peón entra con la contraseña nueva" || { bad "login con la nueva falló"; exit 1; }
CODE=$(HTTP "$BASE/api/admin/users/$ID_P" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"password\":\"x${PEON}Aa1!\",\"acepta_terminos\":true}")
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 400 ] && [ "$FIELD" = "password" ] && ok "contraseña que contiene el username: 400 con campo" || bad "regla username devolvió $CODE campo=$FIELD"

echo "== 5b. PATCH: gestión de roles (admin jamás asigna admin ni owner) =="
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"role":"support"}')
[ "$CODE" = 200 ] && ok "el admin baja a una cuenta user a Soporte: 200" || { bad "admin→support devolvió $CODE"; cat /tmp/qa-body.json; }
R=$(ROLEOF "${TARGET}2")
[ "$R" = "support" ] && ok "la BD refleja el rol support" || bad "rol en BD: $R"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"role":"admin"}')
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 403 ] && [ "$FIELD" = "role" ] && ok "el admin NO asigna Admin: 403 con campo" || bad "admin→admin devolvió $CODE campo=$FIELD"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"role":"owner"}')
[ "$CODE" = 403 ] && ok "el admin NO asigna Owner: 403" || bad "admin→owner devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"role":"boss"}')
[ "$CODE" = 400 ] && ok "rol desconocido del escalafón: 400" || bad "role=boss devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"role":"admin"}')
[ "$CODE" = 200 ] && ok "el owner SÍ asigna Admin: 200" || { bad "owner→admin devolvió $CODE"; cat /tmp/qa-body.json; }
R=$(ROLEOF "${TARGET}2")
[ "$R" = "admin" ] && ok "la BD refleja admin" || bad "rol en BD: $R"
CODE=$(HTTP "$BASE/api/admin/users/$ID_S" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"role":"owner"}')
[ "$CODE" = 200 ] && ok "el owner SÍ crea otro owner (soporte→owner): 200" || { bad "owner→owner devolvió $CODE"; cat /tmp/qa-body.json; }
R=$(ROLEOF "$SUPPORT")
[ "$R" = "owner" ] && ok "la BD refleja el owner nuevo" || bad "rol soporte en BD: $R"
ROLE "$SUPPORT" support >/dev/null && ok "el soporte vuelve a su sitio (directo en BD)" || bad "rollback soporte"
CODE=$(HTTP "$BASE/api/admin/users/$ID_O" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"role":"user"}')
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 403 ] && [ "$FIELD" = "role" ] && ok "el owner no cambia SU propio rol: 403 con campo" || bad "self owner devolvió $CODE campo=$FIELD"
CODE=$(HTTP "$BASE/api/admin/users/$ID_A" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"role":"user"}')
[ "$CODE" = 403 ] && ok "el admin tampoco (a sí mismo): 403" || bad "self admin devolvió $CODE"
CK_T3=$(LOGIN "${TARGET}2" "$QA_PWD")
[ -n "$CK_T3" ] && ok "la cuenta objetivo entra (rol admin vigente)" || { bad "login objetivo falló"; exit 1; }
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"role":"user"}')
CLOSED=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.closedSessions??0)')
[ "$CODE" = 200 ] && [ "$CLOSED" -ge 1 ] && ok "cambiar el rol cierra las sesiones de la cuenta ($CLOSED)" || { bad "owner→user devolvió $CODE cerradas=$CLOSED"; cat /tmp/qa-body.json; }
CODE=$(HTTP "$BASE/api/auth/me" -H "Cookie: $CK_T3")
[ "$CODE" = 401 ] && ok "la sesión de la cuenta editada quedó revocada (401)" || bad "me tras rol devolvió $CODE"
CK_T4=$(LOGIN "${TARGET}2" "$QA_PWD")
OUT=$(curl -s -H "Cookie: $CK_T4" "$BASE/api/auth/activity" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);const t=j.events.map(e=>e.type);console.log(t.includes("role_changed")?"registrado":"falta")})')
[ "$OUT" = "registrado" ] && ok "role_changed en el historial de la cuenta editada" || bad "historial sin role_changed"

echo "== 5c. PATCH: suspensión de cuentas (los admins no se suspenden entre ellos) =="
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":true}')
CLOSED=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.closedSessions??0)')
[ "$CODE" = 200 ] && [ "$CLOSED" -ge 1 ] && ok "el owner suspende una cuenta user: 200 con $CLOSED sesión(es) cerradas" || { bad "suspend devolvió $CODE cerradas=$CLOSED"; cat /tmp/qa-body.json; }
R=$(SUSOF "${TARGET}2")
[ "$R" = "marca" ] && ok "la BD marca suspendedAt" || bad "suspendedAt en BD: $R"
CODE=$(HTTP "$BASE/api/auth/me" -H "Cookie: $CK_T4")
[ "$CODE" = 401 ] && ok "las sesiones de la suspendida murieron (401)" || bad "me de suspendida devolvió $CODE"
XFF="10.7.77.7"
CODE=$(curl -s -o /tmp/qa-body.json -w '%{http_code}' -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -H "X-Forwarded-For: $XFF" -d "{\"username\":\"${TARGET}2\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
MSG=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.error||"")')
[ "$CODE" = 403 ] && echo "$MSG" | grep -q "suspendida" && ok "la cuenta suspendida no entra: 403 con mensaje claro" || bad "login suspendida devolvió $CODE msg=$MSG"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":false}')
R=$(SUSOF "${TARGET}2")
[ "$CODE" = 200 ] && [ "$R" = "null" ] && ok "el owner reactiva la cuenta: 200 y BD limpia" || bad "reactivar devolvió $CODE bd=$R"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"role":"admin"}')
[ "$CODE" = 200 ] && ok "el objetivo promovido a admin (para probar admin→admin)" || bad "promoción devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"suspended":true}')
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 403 ] && [ "$FIELD" = "suspended" ] && ok "un admin NO suspende a otro admin: 403 con campo" || bad "admin→admin suspendió $CODE campo=$FIELD"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":true}')
R=$(SUSOF "${TARGET}2")
[ "$CODE" = 200 ] && [ "$R" = "marca" ] && ok "el owner SÍ suspende a un admin: 200" || bad "owner→admin devolvió $CODE bd=$R"
CODE=$(HTTP "$BASE/api/admin/users/$ID_S" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"role":"owner"}')
[ "$CODE" = 200 ] && ok "soporte promovido a owner (para probar owner→owner)" || bad "promoción soporte devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_S" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":true}')
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 403 ] && [ "$FIELD" = "suspended" ] && ok "las cuentas owner NO se suspenden (ni por el owner): 403" || bad "owner→owner suspendió $CODE campo=$FIELD"
ROLE "$SUPPORT" support >/dev/null && ok "el soporte vuelve a su sitio (directo en BD)" || bad "rollback soporte"
CODE=$(HTTP "$BASE/api/admin/users/$ID_O" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":true}')
[ "$CODE" = 403 ] && ok "nadie suspende su PROPIA cuenta (owner): 403" || bad "self owner devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_A" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"suspended":true}')
[ "$CODE" = 403 ] && ok "nadie suspende su PROPIA cuenta (admin): 403" || bad "self admin devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":false}')
[ "$CODE" = 200 ] && ok "el admin-suspendido reactivado: 200" || bad "reactivar admin devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"role":"user"}')
[ "$CODE" = 200 ] && ok "el objetivo vuelve a user (limpieza)" || bad "rollback rol devolvió $CODE"
CK_T5=$(LOGIN "${TARGET}2" "$QA_PWD")
OUT=$(curl -s -H "Cookie: $CK_T5" "$BASE/api/auth/activity" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);const t=j.events.map(e=>e.type);console.log([t.includes("account_suspended"),t.includes("account_unsuspended")].every(x=>x)?"ambos":"falta")})')
[ "$OUT" = "ambos" ] && ok "account_suspended y account_unsuspended en el historial" || bad "historial de suspensión: $OUT"

echo "== 6. Sesiones de un usuario (GET/DELETE) =="
CODE=$(HTTP "$BASE/api/admin/users/$ID_P/sessions")
[ "$CODE" = 401 ] && ok "GET sesiones sin sesión: 401" || bad "GET sesiones sin sesión devolvió $CODE"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T/sessions" -H "Cookie: $CK_P2")
[ "$CODE" = 403 ] && ok "un peón no gestiona sesiones ajenas: 403" || bad "peón GET sesiones devolvió $CODE"
SID=$(curl -s -H "Cookie: $CK_A" "$BASE/api/admin/users/$ID_P/sessions" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.sessions[0]?j.sessions[0].id:"")})')
[ -n "$SID" ] && ok "el admin ve las sesiones vivas del peón" || bad "sin sesiones listadas"
CODE=$(HTTP "$BASE/api/admin/users/$ID_P/sessions" -X DELETE -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"sessionId\":\"$SID\"}")
[ "$CODE" = 200 ] && ok "el admin cierra UNA sesión del peón" || bad "DELETE una devolvió $CODE"
CODE=$(HTTP "$BASE/api/auth/me" -H "Cookie: $CK_P2")
[ "$CODE" = 401 ] && ok "el peón quedó fuera tras el cierre (401)" || bad "me del peón tras cierre devolvió $CODE"
CK_T=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"${TARGET}2\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_T" ] && ok "la cuenta objetivo entra con su username nuevo" || bad "login objetivo falló"
CODE=$(HTTP "$BASE/api/admin/users/$ID_T/sessions" -X DELETE -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"all":true}')
CLOSED=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.closed??0)')
[ "$CODE" = 200 ] && [ "$CLOSED" -ge 1 ] && ok "cerrar TODAS las sesiones del objetivo ($CLOSED)" || bad "DELETE all devolvió $CODE cerradas=$CLOSED"
CODE=$(HTTP "$BASE/api/admin/users/$ID_O/sessions" -X DELETE -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"all":true}')
[ "$CODE" = 403 ] && ok "el admin NO toca las sesiones de un owner: 403" || bad "admin→owner sesiones devolvió $CODE"

echo "== 7. Rutas: redirects y 404 limpio =="
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/my-account" -H "Cookie: $CK_A")
echo "$LOC" | grep -q '/panel$' && ok "/my-account redirige a /panel" || bad "redirect /my-account → $LOC"
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/my-account/admin/usuarios" -H "Cookie: $CK_A")
echo "$LOC" | grep -q '/panel/admin/usuarios' && ok "/my-account/admin/usuarios → /panel/admin/usuarios" || bad "redirect admin → $LOC"
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/panel" -H "Cookie: $CK_A")
[ -z "$LOC" ] && ok "/panel con sesión se renderiza (sin redirect)" || bad "/panel con sesión redirige a $LOC"
LOC=$(curl -s -o /dev/null -w '%{redirect_url}' "$BASE/panel")
echo "$LOC" | grep -q '/$' && ok "/panel sin sesión va a la portada" || bad "/panel anónimo → $LOC"
# Rutas desconocidas de secciones dinámicas: Next 16 responde 200 con la
# página not-found (auditoría v6.1: el body no lleva NINGÚN dato). La
# propiedad de seguridad que se audita: la respuesta no filtra contenido.
CODE=$(curl -s -o /tmp/qa-nf.html -w '%{http_code}' "$BASE/panel/user/foo" -H "Cookie: $CK_A")
SIN_DATOS=$(grep -cE 'balanceCents|suspendedAt|qafill' /tmp/qa-nf.html || true)
{ [ "$CODE" = "404" ] || { [ "$CODE" = "200" ] && [ "$SIN_DATOS" = "0" ]; }; } \
  && ok "opción desconocida /panel/user/foo sin datos (HTTP $CODE)" || bad "opción rara: HTTP $CODE (datos en el body: $SIN_DATOS)"
CODE=$(curl -s -o /tmp/qa-nf.html -w '%{http_code}' "$BASE/panel/admin/bar" -H "Cookie: $CK_A")
SIN_DATOS=$(grep -cE 'balanceCents|suspendedAt|qafill' /tmp/qa-nf.html || true)
{ [ "$CODE" = "404" ] || { [ "$CODE" = "200" ] && [ "$SIN_DATOS" = "0" ]; }; } \
  && ok "opción admin desconocida /panel/admin/bar sin datos (HTTP $CODE)" || bad "admin/bar: HTTP $CODE (datos en el body: $SIN_DATOS)"

echo "== 8. Navegador: owner edita desde la tabla y abre sesiones =="
agent-browser open "$BASE" >/dev/null 2>&1
    agent-browser find role button click --name "Aceptar" >/dev/null 2>&1 || true   # el banner de cookies reaparece tras cookies clear: hay que aceptarlo ANTES de Entrar
ui_login "$OWNER" "$QA_PWD" && ok "login del owner en el navegador" || bad "no entró: $(agent-browser get url)"
N=$(agent-browser get count 'a[href="/panel/admin/usuarios"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "1" ] && ok "la barra lateral muestra Admin → Usuarios" || bad "enlaces Admin: $N"
agent-browser open "$BASE/panel/admin/usuarios" >/dev/null 2>&1
agent-browser wait --text "Última conexión" --timeout 10000 >/dev/null 2>&1 && ok "la tabla de usuarios carga con las 3 columnas" || bad "la tabla no carga"
N=$(agent-browser get count 'thead th' 2>/dev/null | tr -dc '0-9')
[ "$N" = "4" ] && ok "4 cabeceras: usuario, última conexión, creación y acciones" || bad "cabeceras: $N"
# Esperar DATOS reales, no el esqueleto: la tabla muestra 5 filas "Cargando..."
# mientras el fetch está en vuelo (hallazgo v6.2: la suite contó el skeleton).
agent-browser wait --fn "document.querySelectorAll('tbody button').length > 0" --timeout 30000 >/dev/null 2>&1
N=$(agent-browser get count 'tbody tr' 2>/dev/null | tr -dc '0-9')
# DINÁMICO: el número de filas depende del contenido de la BD QA (las demás
# suites limpian sus usuarios); exigir "20" era test rot (hallazgo v6.2).
[ "$N" -ge 1 ] 2>/dev/null && ok "tabla con $N filas" || bad "filas: $N"
B=$(agent-browser get count 'tbody button' 2>/dev/null | tr -dc '0-9')
[ "$B" = "$N" ] && ok "cada fila muestra Editar (owner edita todo)" || bad "botones Editar: $B para $N filas"
agent-browser screenshot qa-shots/panel-01-usuarios.png >/dev/null 2>&1
# 1) Sesiones: abrir el modal y entrar al apilado de sesiones de esa cuenta
#    (ANTES del cambio de rol: al cambiar el rol se revocan sus sesiones)
agent-browser find role button click --name "Editar" >> qa-shots/log.txt 2>&1
agent-browser wait --text "Editar usuario" --timeout 10000 >/dev/null 2>&1 && ok "el modal de edición abre" || bad "el modal no abrió"
N=$(agent-browser get count '[role="radiogroup"] button' 2>/dev/null | tr -dc '0-9')
[ "$N" = "4" ] && ok "el owner ve las 4 opciones de rol en el modal" || bad "opciones de rol para el owner: $N"
agent-browser find role button click --name "Sesiones activas" >/dev/null 2>&1
agent-browser wait --text "Sesiones de" --timeout 10000 >/dev/null 2>&1 && ok "el modal apilado de sesiones abre" || bad "el modal de sesiones no abrió"
N=0
for _ in 1 2 3 4; do
  N=$(agent-browser get count 'button[aria-label^="Cerrar la sesión"]' 2>/dev/null | tr -dc '0-9')
  [ "$N" -ge 1 ] && break
  sleep 1
done
[ "$N" -ge 1 ] && ok "hay botones para cerrar sesiones ($N)" || bad "botones cerrar: $N"
agent-browser screenshot qa-shots/panel-02-sesiones.png >/dev/null 2>&1
agent-browser press Escape >/dev/null 2>&1
agent-browser sleep 1 2>/dev/null || sleep 1
# 2) Edición: rol + correo + SUSPENSIÓN → guardar → toast (el modal se cierra)
agent-browser find role button click --name "Editar" >/dev/null 2>&1
agent-browser wait --text "Editar usuario" --timeout 10000 >/dev/null 2>&1
agent-browser find role button click --name "Soporte" >/dev/null 2>&1
agent-browser find label "Correo" fill "nvo$STAMP@qa.dev" >/dev/null 2>&1
agent-browser find role checkbox click --name "Suspender esta cuenta" >/dev/null 2>&1
agent-browser find role button click --name "Guardar cambios" >/dev/null 2>&1
agent-browser wait --text "Usuario actualizado" --timeout 10000 >/dev/null 2>&1 && ok "guardado con toast de confirmación" || { bad "el guardado falló"; { echo "--- debug save $(date +%T) ---"; agent-browser get url; agent-browser snapshot 2>/dev/null | rg -i 'textbox|alert|no se pudo|actualizado|error|demasiados|button' | head -30; echo "--- server.log ---"; tail -8 server.log; } > qa-shots/debug-save.txt 2>&1; agent-browser screenshot qa-shots/debug-save.png >/dev/null 2>&1; }
sleep 1
agent-browser get text body 2>/dev/null | rg -q "Soporte" && ok "el badge del rol nuevo se ve en la tabla" || bad "el rol nuevo no aparece en la tabla"
agent-browser get text body 2>/dev/null | rg -q "Suspendida" && ok "el badge Suspendida se ve en la tabla" || bad "el badge Suspendida no aparece"
agent-browser screenshot qa-shots/panel-05-suspendida.png >/dev/null 2>&1

echo "== 8b. Navegador: el admin solo ve Soporte y Usuario en el selector de rol =="
ui_login "$ADMIN" "$QA_PWD" && ok "login del admin en el navegador" || bad "el admin no entró"
agent-browser open "$BASE/panel/admin/usuarios" >/dev/null 2>&1
agent-browser wait --text "Última conexión" --timeout 10000 >/dev/null 2>&1
sleep 1 # margen para que carguen las filas antes del primer click
agent-browser find role button click --name "Editar" >/dev/null 2>&1
agent-browser wait --text "Editar usuario" --timeout 10000 >/dev/null 2>&1 && ok "el modal de edición abre para el admin" || bad "el modal no abrió para el admin"
N=0
for _ in 1 2 3 4; do
  N=$(agent-browser get count '[role="radiogroup"] button' 2>/dev/null | tr -dc '0-9')
  [ "$N" -ge 1 ] && break
  sleep 1
done
[ "$N" = "2" ] && ok "el admin ve SOLO 2 opciones de rol (Soporte y Usuario)" || bad "opciones de rol para el admin: $N"
agent-browser get text body 2>/dev/null | rg -q "Suspendida desde" && ok "el admin ve el aviso de suspensión en el modal" || bad "sin aviso de suspensión"
agent-browser screenshot qa-shots/panel-04-rol-admin.png >/dev/null 2>&1

echo "== 8c. Reactivación desde el API (limpieza del primer toggle) =="
ID_F1=$(UIDOF "${FILL}001")
CODE=$(HTTP "$BASE/api/admin/users/$ID_F1" -X PATCH -H "Cookie: $CK_O" -H 'Content-Type: application/json' -d '{"suspended":false}')
R=$(SUSOF "${FILL}001")
[ "$CODE" = 200 ] && [ "$R" = "null" ] && ok "la cuenta suspendida en el navegador queda reactivada" || bad "reactivar fill001 devolvió $CODE bd=$R"

echo "== 9. Navegador: el peón no ve Admin ni entra por URL =="
ui_login "$PEON" "$NEW_PWD" && ok "login del peón (contraseña puesta por el admin)" || bad "el peón no entró"
N=$(agent-browser get count 'a[href="/panel/admin/usuarios"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "0" ] && ok "el peón NO ve la sección Admin" || bad "el peón ve $N enlaces Admin"
agent-browser open "$BASE/panel/admin/usuarios" >/dev/null 2>&1
sleep 2
URL=$(agent-browser get url)
echo "$URL" | grep -q 'admin' && bad "el peón entró por URL: $URL" || ok "por URL lo devuelve al panel ($URL)"

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
