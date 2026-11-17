#!/usr/bin/env bash
# QA E2E — AUDITORÍA DE ACCIONES DE ADMIN v6.6 (Atarama Account)
#  1) Retención DIFERENCIADA: filas históricas insertadas en BD — la auditoría
#     admin (admin:true) SOBREVIVE 400 días a la purga que sí elimina el
#     historial del usuario (7 días), y el borrado propio del usuario
#     (DELETE all:true / id) NO puede destruir las filas de auditoría.
#  2) Filtros API: tipo / actor / cuenta afectada / texto del detalle /
#     rango de fechas / validaciones 400 / permisos 401-403.
#  3) CSV: formato=csv — Content-Type + adjunto + BOM + cabecera + filas
#     filtradas + escapado RFC 4180 (detalle con coma).
#  4) Navegador: la vista /panel/admin/auditoria con su barra de filtros.
# Servidor: standalone de producción (patrón qa-oidc), build reciente.
set -u
cd /home/z/my-project
BASE=http://localhost:3000
QA=/tmp/qa
mkdir -p "$QA"
PASS=0; FAIL=0
ok() { echo "OK  - $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL- $1"; FAIL=$((FAIL+1)); }
NOC='Content-Type: application/json'
STAMP=$(date +%s | tail -c 6)
ADMIN="auaadm$STAMP"   # staff que ejecuta
PEON="aubusr$STAMP"    # cuenta afectada
USR="aucusr$STAMP"     # usuario sin permisos (403)
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
TOK1="qayape$STAMP"    # token único del depósito (filtro q / CSV)
TOK2="qacoma$STAMP"    # token único del detalle CON coma (escapado CSV)
HOY=$(date -u +%F)

# ── helpers BD (después de qa-env, el .env raíz está sano) ───────────────────
dbq() { bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
await c.connect();
const r = await c.query(process.argv[1]);
console.log(r.rows[0] === undefined ? "" : String(Object.values(r.rows[0])[0]));
await c.end();' "$1" 2>/dev/null; }

# Inserta las filas de la prueba y deja los ids en R1..R6 (una sola conexión).
# FUNCIÓN: debe ejecutarse DESPUÉS de registrar las cuentas (sección 2).
insertar_filas() {
IDS=$(bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { PrismaClient } = require("@prisma/client");
const p = new PrismaClient();
// OJO: bun -e entrega los args desde argv[1] (no argv[2] como node -e)
const [ADMIN, PEON, TOK1, TOK2] = process.argv.slice(1);
const d = (n) => new Date(Date.now() - n * 24 * 60 * 60 * 1000);
(async () => {
  const admin = await p.user.findUnique({ where: { username: ADMIN } });
  const peon = await p.user.findUnique({ where: { username: PEON } });
  if (!admin || !peon) throw new Error("usuarios no encontrados");
  // R1: auditoría de hace 300 días — FUERA de la ventana del historial (7 d)
  // pero DENTRO de la de auditoría admin (365 d): debe SOBREVIVIR a la purga.
  // (La primera versión la sembró a 400 días y la purga la borró LEGÍTIMAMENTE.)
  const r1 = await p.activityLog.create({ data: {
    userId: peon.id, actorId: admin.id, admin: true, type: "account_suspended",
    detail: "Chrome en Windows · 1.1.1.1", ip: "1.1.1.1", createdAt: d(300) } });
  // R2: historial normal de hace 10 días (la purga de 7 días lo ELIMINA)
  const r2 = await p.activityLog.create({ data: {
    userId: peon.id, admin: false, type: "login",
    detail: "Firefox en Linux · 2.2.2.2", ip: "2.2.2.2", createdAt: d(10) } });
  // R3..R6: auditoría de HOY (sobrevive a ambas purgas)
  const mk = (data) => p.activityLog.create({ data });
  const r3 = await mk({ userId: peon.id, actorId: admin.id, admin: true, type: "role_changed",
    detail: "rol soporte desde Admin · 3.3.3.3", ip: "3.3.3.3" });
  const r4 = await mk({ userId: admin.id, admin: true, type: "email_config",
    detail: "SMTP configurado · 4.4.4.4", ip: "4.4.4.4" });   // auto-acción: SIN actorId
  const r5 = await mk({ userId: peon.id, actorId: admin.id, admin: true, type: "credit_deposit",
    detail: `Depósito Yape ${TOK1} · 5.5.5.5`, ip: "5.5.5.5" });
  const r6 = await mk({ userId: peon.id, actorId: admin.id, admin: true, type: "ticket_reply",
    detail: `Respondido, con coma ${TOK2} · 6.6.6.6`, ip: "6.6.6.6" });
  console.log([r1.id, r2.id, r3.id, r4.id, r5.id, r6.id].join(" "));
})().catch((e) => { console.error("INSERT-ERROR:", e.message); process.exit(1); }).finally(() => p.$disconnect())' "$ADMIN" "$PEON" "$TOK1" "$TOK2" 2>"$QA/insert-error.log")
R1=$(echo "$IDS" | awk '{print $1}'); R2=$(echo "$IDS" | awk '{print $2}')
R3=$(echo "$IDS" | awk '{print $3}'); R4=$(echo "$IDS" | awk '{print $4}')
R5=$(echo "$IDS" | awk '{print $5}'); R6=$(echo "$IDS" | awk '{print $6}')
}

cleanup() {
  bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
try {
  await c.connect();
  // Por prefijo (no por nombre exacto): una corrida muerta a mitad deja
  // usuarios con STAMP distintos y nunca más se limpiarían por nombre.
  await c.query(`DELETE FROM "ActivityLog" WHERE "userId" IN (SELECT id FROM "User" WHERE username LIKE ANY($1))`, [["auaadm%","aubusr%","aucusr%"]]);
  await c.query(`DELETE FROM "ActivityLog" WHERE "actorId" IN (SELECT id FROM "User" WHERE username LIKE ANY($1))`, [["auaadm%","aubusr%","aucusr%"]]);
  await c.query(`DELETE FROM "Session" WHERE "userId" IN (SELECT id FROM "User" WHERE username LIKE ANY($1))`, [["auaadm%","aubusr%","aucusr%"]]);
  await c.query(`DELETE FROM "User" WHERE username LIKE ANY($1)`, [["auaadm%","aubusr%","aucusr%"]]);
  await c.end();
} catch (e) { console.log("cleanup:", e.message); await c.end().catch(()=>{}); }
' 2>/dev/null
}

ui_login() {  # de qa-env.sh: login por navegador con reintentos
  local U="$1" P="$2" i
  agent-browser cookies clear >/dev/null 2>&1
  for i in 1 2 3; do
    agent-browser close >/dev/null 2>&1
    agent-browser open "$BASE" >/dev/null 2>&1
    agent-browser wait --text "Ya tengo cuenta" --timeout 30000 >/dev/null 2>&1
    agent-browser find role button click --name "Aceptar" >/dev/null 2>&1 || true
    agent-browser find role button click --name "Entrar" >/dev/null 2>&1
    sleep 1.5
    agent-browser find role button click --name "Entrar" >/dev/null 2>&1 || true
    agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1
    agent-browser find label "Username" fill "$U" >/dev/null 2>&1
    agent-browser find label "Contraseña" fill "$P" >/dev/null 2>&1
    sleep 2
    agent-browser find label "Username" fill "$U" >/dev/null 2>&1
    agent-browser find label "Contraseña" fill "$P" >/dev/null 2>&1
    agent-browser press Enter >/dev/null 2>&1
    agent-browser wait --url "panel" --timeout 30000 >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}

# ── 0. Entorno: postgres + servidor standalone (build reciente) ──────────────
echo "== 0. Postgres + servidor standalone =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
if [ ! -f .next/standalone/server.js ]; then
  bun run build > /dev/null 2>&1
  for i in $(seq 1 180); do [ -f .next/standalone/server.js ] && break; sleep 2; done
fi
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }
cleanup   # restos de una corrida anterior muerta a mitad

# ── 1. Cuentas: staff + afectado + usuario sin permisos ─────────────────────
echo "== 1. Cuentas de la prueba =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/register" -H "$NOC" -d "{\"username\":\"$ADMIN\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = 201 ] && ok "staff registrado" || { bad "registro staff HTTP $CODE"; exit 1; }
ADMIN_USER="$ADMIN" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.ADMIN_USER},data:{role:"admin"}}).then(()=>console.log("OK - promovido")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())' >/dev/null 2>&1 \
  && ok "staff promovido a admin en la BD" || { bad "promoción falló"; exit 1; }
curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" -d "{\"username\":\"$PEON\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" -d "{\"username\":\"$USR\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
CK_A=$(curl -s -D - -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -H 'X-Forwarded-For: 10.6.6.1' -d "{\"username\":\"$ADMIN\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_A" ] && ok "sesión del staff capturada" || { bad "sin cookie de staff"; exit 1; }

# ── 2. Retención DIFERENCIADA: la purga respeta la auditoría admin ──────────
echo "== 2. Retención diferenciada (purga al entrar) =="
insertar_filas   # DESPUÉS de registrar las cuentas (bug de la primera versión:
                 # el bloque se ejecutaba en la zona de helpers, sin usuarios)
[ -n "$R1" ] && ok "6 filas históricas insertadas (R1..R6)" || { bad "insert de filas falló: $(cat "$QA/insert-error.log" 2>/dev/null | tail -3)"; exit 1; }
# La entrada del peón dispara purgeOldActivity(): R2 (10 días, historial) muere;
# R1 (400 días, auditoría admin) SOBREVIVE; R3..R6 (hoy) sobreviven.
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -d "{\"username\":\"$PEON\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
N=$(dbq "SELECT COUNT(*) FROM \"ActivityLog\" WHERE id = '$R2'")
[ "$N" = "0" ] && ok "purga: el historial de 10 días se ELIMINÓ (R2)" || bad "R2 sobrevivió (retención rota): $N"
N=$(dbq "SELECT COUNT(*) FROM \"ActivityLog\" WHERE id = '$R1'")
[ "$N" = "1" ] && ok "purga: la auditoría admin de 300 días SOBREVIVE (R1)" || bad "R1 purgada (auditoría no diferenciada): $N"
N=$(dbq "SELECT COUNT(*) FROM \"ActivityLog\" WHERE id IN ('$R3','$R4','$R5','$R6')")
[ "$N" = "4" ] && ok "purga: la auditoría de hoy intacta (R3..R6)" || bad "R3..R6: $N"

# ── 3. El borrado propio del usuario NO toca la auditoría ────────────────────
echo "== 3. Borrado propio respeta auditoría =="
CK_B=$(curl -s -D - -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -d "{\"username\":\"$PEON\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_B" ] && ok "sesión del afectado capturada" || bad "sin cookie del afectado"
R=$(curl -s -b "$CK_B" -X DELETE "$BASE/api/auth/activity" -H "$NOC" -d '{"all":true}')
echo "$R" | grep -q '"deleted"' && ok "deleteAll del afectado responde (no explota)" || bad "deleteAll: $R"
N=$(dbq "SELECT COUNT(*) FROM \"ActivityLog\" WHERE id IN ('$R1','$R3','$R5','$R6')")
[ "$N" = "4" ] && ok "deleteAll NO destruye las filas de auditoría sobre él (R1/R3/R5/R6)" || bad "auditoría destruida por el usuario: $N quedan"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_B" -X DELETE "$BASE/api/auth/activity" -H "$NOC" -d "{\"id\":\"$R1\"}")
[ "$CODE" = 404 ] && ok "borrar UNA fila de auditoría ajena/protegida → 404" || bad "single delete devolvió $CODE"

# ── 4. Filtros de la API ─────────────────────────────────────────────────────
echo "== 4. Filtros de la API de auditoría =="
JGET() { echo "$1" | bun -e 'const d=await new Response(Bun.stdin.stream()).json(); const v=eval("d." + process.argv.at(-1)); console.log(v === undefined ? "" : String(v))' "$2" 2>/dev/null; }
contiene() { # $1=respuesta JSON $2=id — ¿el listado incluye la fila?
  echo "$1" | grep -q "\"id\":\"$2\""
}
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/api/admin/auditoria")
[ "$CODE" = 401 ] && ok "sin sesión → 401" || bad "sin sesión devolvió $CODE"
CK_U=$(curl -s -D - -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -H 'X-Forwarded-For: 10.6.6.2' -d "{\"username\":\"$USR\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_U" "$BASE/api/admin/auditoria")
[ "$CODE" = 403 ] && ok "usuario normal → 403" || bad "usuario normal devolvió $CODE"

ALL=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria")
# El listado base trae las 150 MÁS RECIENTES (límite interno anti abuso): en
# una BD compartida por baterías anteriores puede haber >150 filas admin:true
# y la fila más ANTIGUA sembrada (R1, 300 días) cae legítimamente fuera. La
# presencia de R1 se exige vía filtros que estrechan el subconjunto (abajo);
# aquí se exige la de R4, siempre entre las recientes.
contiene "$ALL" "$R4" && ok "listado base incluye R4 (reciente; el tope de 150 puede dejar fuera históricas si la BD compartida las acumula)" || bad "el listado base no trae ni R4"

T=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?tipo=account_suspended")
contiene "$T" "$R1" && ! contiene "$T" "$R3" && ok "filtro tipo=account_suspended trae R1 y no R3" || bad "filtro tipo: R1=$(contiene "$T" "$R1" && echo sí || echo no) R3=$(contiene "$T" "$R3" && echo sí || echo no)"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_A" "$BASE/api/admin/auditoria?tipo=no_existe")
[ "$CODE" = 400 ] && ok "tipo desconocido → 400" || bad "tipo desconocido devolvió $CODE"

A=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?actor=$ADMIN")
contiene "$A" "$R4" && contiene "$A" "$R1" && ok "filtro actor=staff trae sus auto-acciones (R4) y sus acciones sobre otro (R1)" || bad "filtro actor no incluye R1/R4"
N=$(JGET "$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?actor=$PEON")" "events.length")
[ "$N" = "0" ] && ok "filtro actor=afectado (que no ejecutó nada admin) → vacío" || bad "actor=PEON trajo $N filas"
N=$(JGET "$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?actor=noexistexyz")" "events.length")
[ "$N" = "0" ] && ok "username de actor desconocido → vacío (sin 500, sin confirmar cuentas)" || bad "actor inexistente: $N"

C=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?cuenta=$PEON")
contiene "$C" "$R1" && contiene "$C" "$R5" && ! contiene "$C" "$R4" \
  && ok "filtro cuenta=afectado trae R1/R5 y deja fuera la auto-acción R4" || bad "filtro cuenta: R1=$(contiene "$C" "$R1" && echo sí || echo no) R4=$(contiene "$C" "$R4" && echo sí || echo no)"

Q=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?q=$TOK1")
contiene "$Q" "$R5" && ! contiene "$Q" "$R3" && ok "filtro q=TOK1 (texto del detalle) aísla R5" || bad "filtro q falló"
Q=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?q=YAPE")
contiene "$Q" "$R5" && ok "filtro q insensible a mayúsculas" || bad "q no es case-insensitive"

D=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?desde=$HOY&hasta=$HOY")
contiene "$D" "$R3" && ! contiene "$D" "$R1" && ok "filtro desde=hoy&hasta=hoy trae R3 y excluye R1 (300 días)" || bad "filtro fechas falló"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_A" "$BASE/api/admin/auditoria?desde=ayer")
[ "$CODE" = 400 ] && ok "fecha malformada → 400" || bad "fecha malformada devolvió $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_A" "$BASE/api/admin/auditoria?tipo=account_suspended&actor=$ADMIN&q=&desde=$HOY")
[ "$CODE" = 200 ] && ok "filtros combinados con vacíos → 200" || bad "combinación devolvió $CODE"

# ── 5. Export CSV ────────────────────────────────────────────────────────────
echo "== 5. Export CSV =="
HDR=$(curl -s -D - -o /dev/null -b "$CK_A" "$BASE/api/admin/auditoria?formato=csv")
echo "$HDR" | grep -qi '^content-type: text/csv' && ok "Content-Type text/csv" || bad "content-type: $(echo "$HDR" | grep -i content-type)"
echo "$HDR" | grep -qi '^content-disposition: attachment; filename="auditoria-admin-' \
  && ok "Content-Disposition adjunto con nombre fechado" || bad "sin adjunto"
BODY=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?formato=csv&q=$TOK1")
PRIMERA=$(echo "$BODY" | head -1 | tr -d '\r')
printf '\xEF\xBB\xBFFecha,Hecho por,Cuenta afectada,Acción,Tipo,Detalle,IP' | grep -qxF "$PRIMERA" \
  && ok "BOM UTF-8 + cabecera exacta" || bad "cabecera CSV: $PRIMERA"
N=$(echo "$BODY" | tail -n +2 | grep -c .)
[ "$N" = "1" ] && ok "CSV filtrado: exactamente 1 fila de datos" || bad "CSV trae $N filas (esperaba 1)"
echo "$BODY" | grep -q "$TOK1" && ok "la fila de datos es la filtrada (TOK1)" || bad "la fila no es TOK1"
BODY=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?formato=csv&q=$TOK2")
echo "$BODY" | grep -q "\"Respondido, con coma $TOK2 · 6.6.6.6\"" \
  && ok "detalle con coma queda ENTRECOMILLADO (RFC 4180)" || bad "escapado de coma falló"
# CSV completo de la cuenta afectada: exactamente las 4 filas sembradas que la
# tienen como target (R1/R3/R5/R6) — determinista aunque la BD compartida
# acumule backlog de otras baterías (el listado SIN filtrar está topado a 150).
N=$(curl -s -b "$CK_A" "$BASE/api/admin/auditoria?formato=csv&cuenta=$PEON" | tail -n +2 | grep -c .)
[ "$N" = "4" ] && ok "CSV filtrado por cuenta afectada: exactamente las 4 filas sembradas" || bad "CSV por cuenta trae $N filas (esperaba 4)"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -b "$CK_U" "$BASE/api/admin/auditoria?formato=csv")
[ "$CODE" = 403 ] && ok "CSV también protegido (usuario normal 403)" || bad "CSV sin permisos: $CODE"

# ── 6. Navegador: la vista con su barra de filtros ───────────────────────────
echo "== 6. Navegador: /panel/admin/auditoria =="
ui_login "$ADMIN" "$QA_PWD" && ok "login del staff en el navegador" || bad "no entró: $(agent-browser get url)"
agent-browser open "$BASE/panel/admin/auditoria" >/dev/null 2>&1
agent-browser wait --text "Auditoría de acciones de admin" --timeout 30000 >/dev/null 2>&1 \
  && ok "la vista de auditoría carga" || bad "la vista no cargó"
agent-browser wait --text "Hecho por (staff)" --timeout 10000 >/dev/null 2>&1 \
  && ok "barra de filtros visible (Acción / Hecho por / Cuenta afectada)" || bad "sin barra de filtros"
agent-browser wait --text "Exportar CSV" --timeout 10000 >/dev/null 2>&1 \
  && ok "botón de exportación CSV visible" || bad "sin botón Exportar CSV"
# Filtro por TEXTO: el detalle único TOK1 deja una sola fila con su badge
agent-browser find label "Buscar en el detalle" fill "$TOK1" >/dev/null 2>&1
agent-browser find role button click --name "Filtrar" >/dev/null 2>&1
agent-browser wait --text "Revisión de depósito" --timeout 15000 >/dev/null 2>&1 \
  && ok "filtro de texto aplicado desde la UI (badge del depósito)" || bad "el filtro de texto no filtró"
# Filtro por ACCIÓN con el <select> nativo (setter nativo + evento change para React)
agent-browser eval '
const el = document.getElementById("aud-tipo");
const set = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, "value").set;
set.call(el, "credit_deposit");
el.dispatchEvent(new Event("change", { bubbles: true }));' >/dev/null 2>&1
agent-browser find role button click --name "Filtrar" >/dev/null 2>&1
agent-browser wait --text "Revisión de depósito" --timeout 15000 >/dev/null 2>&1 \
  && ok "filtro por acción (select nativo) aplicado" || bad "el select de acción no filtró"
# Limpiar restaura el listado completo (R1 de hace 400 días vuelve a la tabla)
agent-browser find role button click --name "Limpiar" >/dev/null 2>&1
agent-browser wait --text "Cambio de rol" --timeout 15000 >/dev/null 2>&1 \
  && ok "Limpiar restaura el listado completo" || bad "Limpiar no restauró"
agent-browser screenshot "$QA/auditoria-admin-filtros.png" >/dev/null 2>&1 || true

# ── Limpieza ─────────────────────────────────────────────────────────────────
cleanup
agent-browser close >/dev/null 2>&1
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null

echo ""
echo "════════ RESULTADO: $PASS PASS / $FAIL FAIL ════════"
exit $FAIL
