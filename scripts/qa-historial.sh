#!/usr/bin/env bash
# QA del Historial de actividad: API (paginación, borrado uno/todos, export
# JSON, propiedad de los datos) + navegador real (tiles de Seguridad con
# flecha, modal de actividad, paginación, salto a la pestaña y borrado total
# con confirmación).
# TODO en UNA llamada: el sandbox mata procesos entre llamadas.
# Nota: en producción la cookie es __Host- con Secure; curl no la reenvía por
# http://, así que se captura del Set-Cookie y se manda como cabecera.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
mkdir -p qa-shots

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
A="qaact$(date +%s | tail -c 5)"
B="qaactb$(date +%s | tail -c 5)"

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

echo "== 1. Usuarios QA (A=$A, B=$B) =="
CODE=$(curl -s -o /tmp/a.json -w '%{http_code}' -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' -d "{\"username\":\"$A\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = 201 ] && ok "usuario A registrado" || { bad "registro A HTTP $CODE"; exit 1; }
CK_A=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$A\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_A" ] && ok "sesión A capturada" || { bad "sin cookie de A"; exit 1; }
CK_B=$(curl -si -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' -d "{\"username\":\"$B\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_B" ] && ok "usuario B registrado con sesión" || { bad "sin cookie de B"; exit 1; }
node scripts/qa-insert-events.mjs "$A" 14 > /tmp/qa-hist-insert.log 2>&1 \
  && ok "14 eventos sintéticos insertados para A" \
  || bad "insert sintético falló: $(tail -1 /tmp/qa-hist-insert.log 2>/dev/null)"

echo "== 2. API: paginación =="
TOTAL=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=10" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.total+"|"+j.events.length)})')
echo "$TOTAL" | grep -q '^16|10$' && ok "página 1: 10 de 16 eventos" || bad "paginación inesperada: $TOTAL"
P2=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?page=2&pageSize=10" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.events.length)})')
[ "$P2" = "6" ] && ok "página 2: 6 eventos" || bad "página 2 tiene $P2"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $CK_A" "$BASE/api/auth/activity?page=0")
[ "$CODE" = 400 ] && ok "page=0 rechazado (400)" || bad "page=0 devolvió $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/auth/activity")
[ "$CODE" = 401 ] && ok "sin sesión: 401" || bad "sin sesión devolvió $CODE"

echo "== 3. API: exportación JSON =="
HEADERS=$(curl -s -D - -o /tmp/export.json -H "Cookie: $CK_A" "$BASE/api/auth/activity?export=json")
echo "$HEADERS" | grep -qi 'content-disposition: attachment; filename="atarama-historial-' && ok "Content-Disposition adjunto" || bad "falta Content-Disposition"
EXP=$(node -e 'const j=require("/tmp/export.json");console.log(j.total+"|"+(j.eventos[0].userAgent!==undefined))')
echo "$EXP" | grep -q '^16|true$' && ok "JSON completo: 16 eventos con userAgent" || bad "export raro: $EXP"

echo "== 4. API: borrado y propiedad =="
ID_B=$(curl -s -H "Cookie: $CK_B" "$BASE/api/auth/activity?pageSize=1" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).events[0].id))')
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$BASE/api/auth/activity" -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"id\":\"$ID_B\"}")
[ "$CODE" = 404 ] && ok "A no puede borrar un evento de B (404)" || bad "borrar ajeno devolvió $CODE"
ID_A=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=1" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).events[0].id))')
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$BASE/api/auth/activity" -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"id\":\"$ID_A\"}")
[ "$CODE" = 200 ] && ok "A borra su propio evento (200)" || bad "borrar propio devolvió $CODE"
T=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=1" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).total))')
[ "$T" = "16" ] && ok "total se mantiene en 16 (borra 1, registra la limpieza)" || bad "total tras borrar 1: $T"
HAS=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=3" | grep -c activity_deleted)
[ "$HAS" -ge 1 ] && ok "el borrado quedó registrado (activity_deleted)" || bad "no aparece activity_deleted"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE "$BASE/api/auth/activity" -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"id\":\"$ID_A\"}")
[ "$CODE" = 404 ] && ok "reborrar el mismo id: 404" || bad "reborrar devolvió $CODE"

echo "== 5. Navegador: tiles de Seguridad y modal de actividad =="
ui_login "$A" "$QA_PWD" && ok "login en el navegador" || bad "no entró: $(agent-browser get url)"
agent-browser open "$BASE/panel/user/seguridad" >/dev/null 2>&1
agent-browser wait --text "Verificación en dos pasos" --timeout 10000 >/dev/null 2>&1 && ok "Seguridad carga" || bad "Seguridad no carga"
# El login del navegador acaba de añadir un evento: total dinámico, no fijo.
T_A=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=1" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).total))')
[ "$T_A" -ge 11 ] && ok "total actual de A: $T_A eventos" || { bad "total de A insuficiente: $T_A"; exit 1; }
# La tarjeta NO muestra contenido hasta que se pulsa (queja del dueño)
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "0" ] && ok "sin pulsar nada, ninguna tarjeta muestra eventos" || bad "contenido visible sin pulsar: $N filas"
# Sin botones sueltos: el 2FA se abre desde el tile con la flecha (queja del dueño)
N=$(agent-browser get count 'button:has-text("Activar")' 2>/dev/null | tr -dc '0-9')
[ "$N" = "0" ] && ok "no hay botón suelto Activar (todo es tile)" || bad "quedan $N botones Activar"
agent-browser screenshot qa-shots/hist-01-seguridad.png >/dev/null 2>&1
# El tile del 2FA abre el modal de alta con QR
agent-browser find role button click --name "Verificación en dos pasos" >/dev/null 2>&1
agent-browser wait --text "Paso 1 de 2" --timeout 10000 >/dev/null 2>&1 && ok "el tile del 2FA abre el modal de alta" || bad "el tile 2FA no abrió el modal"
agent-browser press Escape >/dev/null 2>&1; sleep 1
# El tile del Historial abre el MODAL de actividad
agent-browser find role button click --name "Historial de actividad" >/dev/null 2>&1
agent-browser wait --text "Actividad reciente" --timeout 10000 >/dev/null 2>&1 && ok "el tile del Historial abre el MODAL de actividad" || bad "el modal no abrió"
sleep 1
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "10" ] && ok "modal página 1: 10 eventos con su papelera" || bad "filas en el modal: $N"
agent-browser screenshot qa-shots/hist-01b-modal.png >/dev/null 2>&1
agent-browser find role button click --name "Siguiente" >/dev/null 2>&1
sleep 2
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "$((T_A - 10))" ] && ok "modal Siguiente → $((T_A - 10)) restantes" || bad "filas modal página 2: $N (esperaba $((T_A - 10)))"
agent-browser find role button click --name "Anterior" >/dev/null 2>&1
sleep 2
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "10" ] && ok "modal Anterior → página 1 otra vez" || bad "filas al volver en el modal: $N"
agent-browser find role button click --name "Ver historial completo" >/dev/null 2>&1
agent-browser wait --url "historial" --timeout 10000 >/dev/null 2>&1 \
  && ok "desde el modal se va a la pestaña Historial" || bad "no navegó al historial: $(agent-browser get url)"

echo "== 6. Navegador: pestaña Historial con paginación =="
agent-browser screenshot qa-shots/hist-02-tabla.png >/dev/null 2>&1
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "10" ] && ok "página 1: 10 filas con su botón de borrado" || bad "filas en página 1: $N"
agent-browser find role button click --name "Siguiente" >/dev/null 2>&1
sleep 2
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "$((T_A - 10))" ] && ok "Siguiente → página 2 con las $((T_A - 10)) restantes" || bad "filas en página 2: $N (esperaba $((T_A - 10)))"
agent-browser screenshot qa-shots/hist-02b-pagina2.png >/dev/null 2>&1
agent-browser find role button click --name "Anterior" >/dev/null 2>&1
sleep 2
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "10" ] && ok "Anterior → vuelta a página 1" || bad "filas al volver: $N"

echo "== 7. Navegador: borrado total con confirmación =="
agent-browser find role button click --name "Borrar todo" >/dev/null 2>&1
agent-browser wait --text "¿Borrar TODO el historial?" --timeout 8000 >/dev/null 2>&1 && ok "diálogo de confirmación abre" || bad "no hay confirmación"
T0=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=1" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).total))')
agent-browser find role button click --name "Cancelar" >/dev/null 2>&1
sleep 1
T1=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=1" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>console.log(JSON.parse(d).total))')
[ "$T1" = "$T0" ] && ok "Cancelar no borra nada (total $T1 intacto)" || bad "Cancelar cambió el total ($T0 → $T1)"
agent-browser find role button click --name "Borrar todo" >/dev/null 2>&1
agent-browser wait --text "¿Borrar TODO el historial?" --timeout 8000 >/dev/null 2>&1
agent-browser find role button click --name "Sí, borrar todo" >/dev/null 2>&1
agent-browser wait --text "Historial de actividad borrado" --timeout 10000 >/dev/null 2>&1 \
  && ok "tras borrar todo queda solo la limpieza registrada" || bad "el borrado total no se reflejó"
sleep 1
N=$(agent-browser get count 'button[aria-label^="Eliminar evento"]' 2>/dev/null | tr -dc '0-9')
[ "$N" = "1" ] && ok "queda 1 única fila (la purga)" || bad "filas tras purga: $N"
agent-browser screenshot qa-shots/hist-03-purgado.png >/dev/null 2>&1
T=$(curl -s -H "Cookie: $CK_A" "$BASE/api/auth/activity?pageSize=1" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.total+"|"+j.events[0].type)})')
echo "$T" | grep -q '^1|activity_purged$' && ok "el API confirma la purga hecha desde la UI" || bad "API tras purga UI: $T"

echo "== 8. Cierre: B purga desde la API =="
CODE=$(curl -s -o /tmp/purge.json -w '%{http_code}' -X DELETE "$BASE/api/auth/activity" -H "Cookie: $CK_B" -H 'Content-Type: application/json' -d '{"all":true}')
[ "$CODE" = 200 ] && ok "B borra todo su historial" || bad "purga de B HTTP $CODE"
T=$(curl -s -H "Cookie: $CK_B" "$BASE/api/auth/activity?pageSize=10" | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);console.log(j.total+"|"+j.events[0].type)})')
echo "$T" | grep -q '^1|activity_purged$' && ok "a B solo le queda el evento de la purga" || bad "estado de B: $T"

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
