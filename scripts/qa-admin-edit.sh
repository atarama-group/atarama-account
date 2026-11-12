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

echo "== 0. Postgres + servidor standalone (build reciente) =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; sleep 1
set -a; . ./.env; set +a
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# cookie(username): registra y entra; devuelve la cookie de sesión
REG() {
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\"}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\"}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(e=>{console.log(e.message);process.exit(1)}).finally(()=>p.$disconnect())'; }
UIDOF() { U="$1" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findUnique({where:{username:process.env.U},select:{id:true}}).then(u=>console.log(u?u.id:"")).catch(()=>console.log("")).finally(()=>p.$disconnect())'; }
HTTP() { curl -s -o /tmp/qa-body.json -w '%{http_code}' "${@:2}" "$1"; }

echo "== 1. Cuentas de prueba (admin, owner, peón, soporte y objetivo) =="
CK_A=$(REG "$ADMIN") && [ -n "$CK_A" ] && ok "admin registrado y con sesión" || { bad "sin cookie admin"; exit 1; }
ROLE "$ADMIN" admin >/dev/null && ok "promovido a admin" || bad "promoción admin"
CK_O=$(REG "$OWNER") && [ -n "$CK_O" ] && ok "owner registrado y con sesión" || { bad "sin cookie owner"; exit 1; }
ROLE "$OWNER" owner >/dev/null && ok "promovido a owner" || bad "promoción owner"
CK_P=$(REG "$PEON") && [ -n "$CK_P" ] && ok "peón registrado" || { bad "sin cookie peón"; exit 1; }
CK_T=$(REG "$TARGET") && [ -n "$CK_T" ] && ok "cuenta objetivo registrada" || { bad "sin cookie objetivo"; exit 1; }
CK_S=$(REG "$SUPPORT") && [ -n "$CK_S" ] && ok "soporte registrado" || { bad "sin cookie soporte"; exit 1; }
ROLE "$SUPPORT" support >/dev/null && ok "promovido a soporte" || bad "promoción soporte"
node scripts/qa-insert-users.mjs "$FILL" 3 >/dev/null 2>&1 && ok "3 cuentas de relleno" || bad "relleno no insertado"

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
CODE=$(HTTP "$BASE/api/admin/users/$ID_P" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"password\":\"$NEW_PWD\"}")
CLOSED=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.closedSessions??0)')
[ "$CODE" = 200 ] && [ "$CLOSED" -ge 1 ] && ok "contraseña puesta por el admin: 200 con $CLOSED sesión(es) cerradas" || { bad "PATCH password devolvió $CODE cerradas=$CLOSED"; cat /tmp/qa-body.json; }
CODE=$(HTTP "$BASE/api/auth/me" -H "Cookie: $CK_P")
[ "$CODE" = 401 ] && ok "la sesión vieja del peón quedó revocada (401)" || bad "me del peón tras cambio devolvió $CODE"
CK_P2=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$PEON\",\"password\":\"$NEW_PWD\"}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_P2" ] && ok "el peón entra con la contraseña nueva" || { bad "login con la nueva falló"; exit 1; }
CODE=$(HTTP "$BASE/api/admin/users/$ID_P" -X PATCH -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"password\":\"x${PEON}Aa1!\"}")
FIELD=$(node -e 'const j=require("/tmp/qa-body.json");console.log(j.field||"")')
[ "$CODE" = 400 ] && [ "$FIELD" = "password" ] && ok "contraseña que contiene el username: 400 con campo" || bad "regla username devolvió $CODE campo=$FIELD"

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
CK_T=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"${TARGET}2\",\"password\":\"$QA_PWD\"}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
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
CODE=$(HTTP "$BASE/panel/user/foo" -H "Cookie: $CK_A")
[ "$CODE" = 404 ] && ok "opción desconocida /panel/user/foo → 404" || bad "opción rara devolvió $CODE"
CODE=$(HTTP "$BASE/panel/admin/bar" -H "Cookie: $CK_A")
[ "$CODE" = 404 ] && ok "opción admin desconocida /panel/admin/bar → 404" || bad "admin/bar devolvió $CODE"

echo "== 8. Navegador: owner edita desde la tabla y abre sesiones =="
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
N=$(agent-browser get count 'a[href="/panel/admin/usuarios"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "1" ] && ok "la barra lateral muestra Admin → Usuarios" || bad "enlaces Admin: $N"
agent-browser open "$BASE/panel/admin/usuarios" >/dev/null 2>&1
agent-browser wait --text "Última conexión" --timeout 10000 >/dev/null 2>&1 && ok "la tabla de usuarios carga con las 3 columnas" || bad "la tabla no carga"
N=$(agent-browser get count 'thead th' 2>/dev/null | tr -dc '0-9')
[ "$N" = "4" ] && ok "4 cabeceras: usuario, última conexión, creación y acciones" || bad "cabeceras: $N"
N=$(agent-browser get count 'tbody tr' 2>/dev/null | tr -dc '0-9')
[ "$N" = "20" ] && ok "página 1: 20 filas" || bad "filas: $N"
N=$(agent-browser get count 'tbody button' 2>/dev/null | tr -dc '0-9')
[ "$N" = "20" ] && ok "las 20 filas muestran Editar (owner edita todo)" || bad "botones Editar: $N"
agent-browser screenshot qa-shots/panel-01-usuarios.png >/dev/null 2>&1
# 1) Edición: correo nuevo → guardar → toast de confirmación (el modal se cierra)
agent-browser find role button click --name "Editar" >> qa-shots/log.txt 2>&1
agent-browser wait --text "Editar usuario" --timeout 10000 >/dev/null 2>&1 && ok "el modal de edición abre" || bad "el modal no abrió"
agent-browser find label "Correo" fill "nvo$STAMP@qa.dev" >/dev/null 2>&1
agent-browser find role button click --name "Guardar cambios" >/dev/null 2>&1
agent-browser wait --text "Usuario actualizado" --timeout 10000 >/dev/null 2>&1 && ok "guardado con toast de confirmación" || { bad "el guardado falló"; { echo "--- debug save $(date +%T) ---"; agent-browser get url; agent-browser snapshot 2>/dev/null | rg -i 'textbox|alert|no se pudo|actualizado|error|demasiados|button' | head -30; echo "--- server.log ---"; tail -8 server.log; } > qa-shots/debug-save.txt 2>&1; agent-browser screenshot qa-shots/debug-save.png >/dev/null 2>&1; }
# 2) Sesiones: reabrir el modal y entrar al apilado de sesiones de esa cuenta
agent-browser sleep 1 2>/dev/null || sleep 1
agent-browser find role button click --name "Editar" >/dev/null 2>&1
agent-browser wait --text "Editar usuario" --timeout 10000 >/dev/null 2>&1
agent-browser find role button click --name "Sesiones activas" >/dev/null 2>&1
agent-browser wait --text "Sesiones de" --timeout 10000 >/dev/null 2>&1 && ok "el modal apilado de sesiones abre" || bad "el modal de sesiones no abrió"
sleep 1
N=$(agent-browser get count 'button[aria-label^="Cerrar la sesión"]' 2>/dev/null | tr -dc '0-9')
[ "$N" -ge 1 ] && ok "hay botones para cerrar sesiones ($N)" || bad "botones cerrar: $N"
agent-browser screenshot qa-shots/panel-02-sesiones.png >/dev/null 2>&1

echo "== 9. Navegador: el peón no ve Admin ni entra por URL =="
agent-browser cookies clear >/dev/null 2>&1
agent-browser open "$BASE" >/dev/null 2>&1
sleep 2
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 10000 >/dev/null 2>&1
agent-browser find label "Username" fill "$PEON" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$NEW_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1 && ok "login del peón (contraseña puesta por el admin)" || bad "el peón no entró"
N=$(agent-browser get count 'a[href="/panel/admin/usuarios"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "0" ] && ok "el peón NO ve la sección Admin" || bad "el peón ve $N enlaces Admin"
agent-browser open "$BASE/panel/admin/usuarios" >/dev/null 2>&1
sleep 2
URL=$(agent-browser get url)
echo "$URL" | grep -q 'admin' && bad "el peón entró por URL: $URL" || ok "por URL lo devuelve al panel ($URL)"

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
