#!/usr/bin/env bash
# QA de la sección Admin · Usuarios (API + navegador) y del cierre de la
# sesión propia desde el modal de sesiones. TODO en UNA llamada: el sandbox
# mata procesos entre llamadas.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
mkdir -p qa-shots

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
ADMIN="qaadm$STAMP"
PEON="qapeon$STAMP"
FILL="qafill$STAMP"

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

echo "== 1. Usuarios: admin (A=$ADMIN) y peón sin permisos (B=$PEON) =="
CODE=$(curl -s -o /tmp/admreg.json -w '%{http_code}' -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' -d "{\"username\":\"$ADMIN\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = 201 ] && ok "admin registrado" || { bad "registro admin HTTP $CODE"; exit 1; }
# La promoción manual de roles llegará con el panel: en QA se hace en la BD
ADMIN_USER="$ADMIN" node -e 'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.ADMIN_USER},data:{role:"admin"}}).then(u=>console.log("OK - promovido a admin:",u.username)).catch(e=>{console.log("FAIL- promocion: "+e.message);process.exit(1)}).finally(()=>p.$disconnect())' | tee /tmp/prom.txt | grep -q '^OK' && ok "promovido a admin en la BD" || { bad "no se pudo promover"; exit 1; }
CK_A=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$ADMIN\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_A" ] && ok "sesión del admin capturada" || { bad "sin cookie de A"; exit 1; }
CODE=$(curl -s -o /tmp/peonreg.json -w '%{http_code}' -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' -d "{\"username\":\"$PEON\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = 201 ] && ok "peón registrado" || { bad "registro peón HTTP $CODE"; exit 1; }
CK_B=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$PEON\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_B" ] && ok "sesión del peón capturada" || { bad "sin cookie de B"; exit 1; }

echo "== 2. Relleno: 24 cuentas sintéticas para probar la paginación =="
node scripts/qa-insert-users.mjs "$FILL" 24 >/dev/null 2>&1 && ok "24 cuentas insertadas" || bad "no se insertaron las cuentas"

echo "== 3. API admin/users: permisos =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/admin/users")
[ "$CODE" = 401 ] && ok "sin sesión: 401" || bad "sin sesión devolvió $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $CK_B" "$BASE/api/admin/users")
[ "$CODE" = 403 ] && ok "cuenta user: 403 (no ve el panel)" || bad "user devolvió $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $CK_A" "$BASE/api/admin/users?page=0")
[ "$CODE" = 400 ] && ok "page=0 rechazado (400)" || bad "page=0 devolvió $CODE"

echo "== 4. API admin/users: paginación y orden desc =="
curl -s -H "Cookie: $CK_A" "$BASE/api/admin/users" > /tmp/users1.json
node -e 'const j=require("/tmp/users1.json");const sorted=j.users.every((u,i)=>i===0||new Date(j.users[i-1].createdAt)>=new Date(u.createdAt));console.log([j.total,j.users.length,j.pageSize,j.pages,sorted,typeof j.users[0].balanceCents,j.users[0].username].join("|"))' > /tmp/chk1.txt
IFS='|' read -r T P1 PS PAGES SORTED SESTYPE FIRST <<< "$(cat /tmp/chk1.txt)"
[ "$P1" = "20" ] && ok "página 1: 20 usuarios (pageSize por defecto 20)" || bad "página 1 trae $P1"
[ "$PAGES" = "$(( (T + 19) / 20 ))" ] && ok "pages = ceil(total/20) = $PAGES (total $T)" || bad "pages=$PAGES para total=$T"
[ "$SORTED" = "true" ] && ok "orden desc por creación verificado" || bad "la página 1 no está en desc"
[ "$SESTYPE" = "number" ] && ok "cada usuario trae su saldo de créditos" || bad "balanceCents no es número: $SESTYPE"
NEWEST=$(node -e 'const {PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.findFirst({orderBy:{createdAt:"desc"},select:{username:true}}).then(u=>console.log(u?u.username:"")).finally(()=>p.$disconnect())')
[ "$FIRST" = "$NEWEST" ] && ok "el primero de la tabla es la cuenta más nueva de la BD ($NEWEST)" || bad "primero inesperado: $FIRST (BD dice $NEWEST)"
EXP2=$(( T > 40 ? 20 : T - 20 ))
P2ROWS=$(curl -s -H "Cookie: $CK_A" "$BASE/api/admin/users?page=2" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).users.length))')
[ "$P2ROWS" = "$EXP2" ] && ok "página 2: $EXP2 usuarios" || bad "página 2 tiene $P2ROWS (esperaba $EXP2)"
CLAMP=$(curl -s -H "Cookie: $CK_A" "$BASE/api/admin/users?pageSize=999" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).pageSize))')
[ "$CLAMP" = "50" ] && ok "pageSize=999 se fija al máximo 50" || bad "clamp devolvió $CLAMP"
LASTOK=$(curl -s -H "Cookie: $CK_A" "$BASE/api/admin/users?page=$PAGES" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.users.length>0&&j.page===j.pages)})')
[ "$LASTOK" = "true" ] && ok "última página ($PAGES) tiene contenido" || bad "última página vacía"

echo "== 5. API sesiones: cerrar la sesión propia =="
JTI=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/sessions" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).current))')
[ -n "$JTI" ] && ok "jti de la sesión propia obtenido" || { bad "sin jti propio"; exit 1; }
CLOSED=$(curl -s -X DELETE "$BASE/api/auth/sessions" -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"sessionId\":\"$JTI\"}" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).currentClosed))')
[ "$CLOSED" = "true" ] && ok "DELETE de la sesión propia → currentClosed" || bad "currentClosed=$CLOSED"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $CK_A" "$BASE/api/auth/me")
[ "$CODE" = 401 ] && ok "tras cerrarla, la cookie ya no vale (401)" || bad "me tras autocierre devolvió $CODE"
# Nueva sesión del admin para la parte de navegador
CK_A=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$ADMIN\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_A" ] && ok "sesión del admin renovada" || { bad "sin cookie de A (2ª)"; exit 1; }

echo "== 6. Navegador: admin ve la sección Admin y la tabla =="
ui_login "$ADMIN" "$QA_PWD" && ok "login del admin en el navegador" || bad "no entró: $(agent-browser get url)"
N=$(agent-browser get count 'a[href="/panel/admin/usuarios"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "1" ] && ok "la barra lateral muestra Admin → Usuarios" || bad "enlaces Admin en la barra: $N"
agent-browser open "$BASE/panel/admin/usuarios" >/dev/null 2>&1
agent-browser wait --text "Última conexión" --timeout 10000 >/dev/null 2>&1 && ok "la tabla de usuarios carga" || bad "la tabla no carga"
sleep 1
N=$(agent-browser get count 'tbody tr' 2>/dev/null | tr -dc '0-9')
[ "$N" = "20" ] && ok "tabla página 1: 20 filas" || bad "filas en página 1: $N"
agent-browser screenshot qa-shots/adm-01-usuarios.png >/dev/null 2>&1
agent-browser find role button click --name "Siguiente" >/dev/null 2>&1
sleep 2
N=$(agent-browser get count 'tbody tr' 2>/dev/null | tr -dc '0-9')
[ "$N" = "$EXP2" ] && ok "Siguiente → página 2 con $EXP2 filas" || bad "filas en página 2: $N (esperaba $EXP2)"
agent-browser screenshot qa-shots/adm-02-pagina2.png >/dev/null 2>&1
agent-browser find role button click --name "Anterior" >/dev/null 2>&1
sleep 2
N=$(agent-browser get count 'tbody tr' 2>/dev/null | tr -dc '0-9')
[ "$N" = "20" ] && ok "Anterior → vuelta a página 1" || bad "filas al volver: $N"

echo "== 7. Navegador: el peón no ve Admin ni entra por la URL =="
ui_login "$PEON" "$QA_PWD" && ok "login del peón" || bad "el peón no entró"
N=$(agent-browser get count 'a[href="/panel/admin/usuarios"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "0" ] && ok "el peón NO ve la sección Admin" || bad "el peón ve $N enlaces Admin"
agent-browser open "$BASE/panel/admin/usuarios" >/dev/null 2>&1
sleep 2
URL=$(agent-browser get url)
echo "$URL" | grep -q 'admin' && bad "el peón entró por URL: $URL" || ok "por URL lo devuelve al panel ($URL)"

echo "== 8. Navegador: cerrar la sesión propia desde el modal de sesiones =="
agent-browser open "$BASE/panel/user/seguridad" >/dev/null 2>&1
agent-browser wait --text "Verificación en dos pasos" --timeout 10000 >/dev/null 2>&1
agent-browser find role button click --name "Sesiones activas" >/dev/null 2>&1
agent-browser wait --text "Dónde está tu cuenta abierta ahora mismo" --timeout 10000 >/dev/null 2>&1 && ok "el modal de sesiones abre" || bad "el modal no abrió"
sleep 1  # las filas cargan al abrir el modal
N=$(agent-browser get count 'button[aria-label="Cerrar y salir de Atarama"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "1" ] && ok "la sesión propia tiene su botón Cerrar y salir" || bad "botones Cerrar y salir: $N"
agent-browser screenshot qa-shots/adm-03-sesiones.png >/dev/null 2>&1
agent-browser find role button click --name "Cerrar y salir" >/dev/null 2>&1
sleep 3
URL=$(agent-browser get url)
echo "$URL" | grep -q 'panel' && bad "no nos llevó a la portada: $URL" || ok "cerrarse a sí mismo devuelve a la portada"

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
