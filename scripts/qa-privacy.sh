#!/usr/bin/env bash
# QA PRIVACIDAD — las dos funciones nuevas de la v5.6, de punta a punta:
#   1. EXPORT «todo sobre mí»: POST /api/account/export → ZIP con datos.json
#      (cuenta, sesiones, actividad, créditos, comprobantes, apps, correos) +
#      foto + comprobantes como archivos. Sin sesión → 401. El contenido se
#      verifica ABRIENDO el ZIP (fflate) y leyendo el JSON de verdad.
#   2. BLOQUEO DE CORREOS (opt-out): el interruptor del usuario y el filtro
#      central de send.ts — un destinatario en opt-out no recibe NADA aunque
#      las apps hermanas o el staff lo pidan; si TODOS están en opt-out, ni se
#      consulta el proveedor (el error de opt-out sale antes que el de «sin
#      proveedor», así la suite puede distinguirlos sin SMTP real).
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
PEO="priv$STAMP" OWN="own$STAMP"
PEO_EMAIL="peon$STAMP@qa.test"
NOC='Content-Type: application/json'
JTMP=/tmp/qa-priv.json
EXP=/tmp/qa-priv-exp.zip
PNG=/tmp/qa-priv.png

HTTP() { curl -s -o "$JTMP" -w '%{http_code}' "${@:2}" "$1"; }
# Descarga del export a SU archivo (HTTP siempre escribe en $JTMP: dos -o a la
# vez harían que el ZIP cayera en JTMP y $EXP quedaría vacío).
EXPDN() { curl -s -o "$EXP" -w '%{http_code}' -X POST -H "Cookie: $1" "$BASE/api/account/export"; }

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
# SETEMAIL: da correo al peón (lo gestiona el staff normalmente).
SETEMAIL() { E="$1" U="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{email:process.env.E}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }

echo "== 0. Entorno: postgres + push (crea emailOptOut si faltaba) + server =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
bunx prisma db push --skip-generate >/dev/null 2>&1 || true
pkill -f "standalone/server.js" 2>/dev/null
for i in $(seq 1 30); do pgrep -f "standalone/server.js" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
export YAPE_PHONE=951213845
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# Pre-limpieza: solo la BD embebida de QA.
PEO="$PEO" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.OWN]}}});const ids=us.map(u=>u.id);await p.depositTicket.deleteMany({where:{userId:{in:ids}}});await p.creditTransaction.deleteMany({where:{userId:{in:ids}}});await p.creditAccount.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.recoveryCode.deleteMany({where:{userId:{in:ids}}});await p.oidcAuthorization.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1
CLEAN=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();Promise.all([p.emailConfig.deleteMany({}),p.emailAppKey.deleteMany({}),p.paymentAppKey.deleteMany({}),p.oidcClient.deleteMany({}),p.oidcCode.deleteMany({}),p.oidcToken.deleteMany({}),p.oidcSigningKey.deleteMany({})]).then(()=>console.log("ok")).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
[ "$CLEAN" = "ok" ] && ok "BD de QA limpia" || bad "no se pudo limpiar la BD"

# PNG válido de 1×1 (magic bytes reales) para el comprobante.
node -e "const fs=require('fs');fs.writeFileSync('$PNG',Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0300050201cfa02d0d0000000049454e44ae426082','hex'))"

echo "== 1. Export y opt-out SIN sesión: 401 =="
CODE=$(HTTP "$BASE/api/account/export" -X POST)
assert_eq "export sin sesión" "$CODE" 401
CODE=$(HTTP "$BASE/api/account/email-optout")
assert_eq "opt-out sin sesión" "$CODE" 401

echo "== 2. Cuentas: peón (user, con correo) + owner =="
CK_P=$(REG "$PEO") && [ -n "$CK_P" ] && ok "peón registrado y con sesión" || { bad "sin cookie peón"; exit 1; }
CK_O=$(REG "$OWN") && [ -n "$CK_O" ] && ok "owner registrado" || bad "sin cookie owner"
ROLE "$OWN" owner >/dev/null && ok "promovido a owner" || bad "promoción owner"
SETEMAIL "$PEO_EMAIL" "$PEO" >/dev/null && ok "peón con correo $PEO_EMAIL" || bad "no se pudo poner el correo"

echo "== 3. Export con sesión: ZIP válido y datos.json REAL =="
CODE=$(EXPDN "$CK_P")
assert_eq "export con sesión" "$CODE" 200
MAGIC=$(head -c 2 "$EXP" 2>/dev/null)
[ "$MAGIC" = "PK" ] && ok "el cuerpo es un ZIP (magic PK)" || bad "el cuerpo no es un ZIP"
NAMES=$(bun -e 'const{unzipSync}=require("fflate");const z=unzipSync(require("fs").readFileSync("/tmp/qa-priv-exp.zip"));console.log(Object.keys(z).join("|"))' 2>/dev/null)
echo "$NAMES" | grep -q 'datos.json' && ok "el ZIP trae datos.json" || bad "falta datos.json ($NAMES)"
CHECK=$(bun -e 'const{unzipSync}=require("fflate");const z=unzipSync(require("fs").readFileSync("/tmp/qa-priv-exp.zip"));const d=JSON.parse(new TextDecoder().decode(z["datos.json"]));console.log([d.cuenta.username==="'$PEO'",(d.sesiones||[]).length>=1,d.actividad.total>=1,typeof d.creditos.cuenta.balanceCents==="number",d.correos.opt_out===false,Array.isArray(d.comprobantes_yape_plin.entradas),(d._excluido_por_seguridad||"").includes("dos pasos")].join("|"))' 2>/dev/null)
[ "$CHECK" = "true|true|true|true|true|true|true" ] && ok "datos.json: cuenta+sesiones+actividad+créditos+correos+comprobantes+aviso de exclusiones" || bad "datos.json incompleto ($CHECK)"
echo "$NAMES" | grep -q 'comprobantes/' && bad "aún sin comprobante subido NO debe haber fotos" || ok "sin comprobantes aún: el ZIP no trae carpeta de fotos"

echo "== 4. Comprobante subido → el export lo incluye como ARCHIVO =="
CODE=$(HTTP "$BASE/api/credits/deposits" -H "Cookie: $CK_P" -X POST -F "image=@$PNG;type=image/png" -F "description=subido por qa-privacy")
assert_eq "subida de comprobante" "$CODE" 201
CODE=$(EXPDN "$CK_P")
[ "$CODE" = 200 ] || bad "segundo export devolvió $CODE"
NAMES=$(bun -e 'const{unzipSync}=require("fflate");const z=unzipSync(require("fs").readFileSync("/tmp/qa-priv-exp.zip"));console.log(Object.keys(z).join("|"))' 2>/dev/null)
echo "$NAMES" | grep -q 'comprobantes/ticket-.*\.png' && ok "el ZIP trae la foto del comprobante" || bad "falta la foto ($NAMES)"
CHECK=$(bun -e 'const{unzipSync}=require("fflate");const z=unzipSync(require("fs").readFileSync("/tmp/qa-priv-exp.zip"));const d=JSON.parse(new TextDecoder().decode(z["datos.json"]));const e=d.comprobantes_yape_plin.entradas[0];console.log([e.description==="subido por qa-privacy",e.archivo!==null,z[e.archivo]!==undefined].join("|"))' 2>/dev/null)
[ "$CHECK" = "true|true|true" ] && ok "el JSON referencia el archivo y este existe dentro del ZIP" || bad "referencia del comprobante rota ($CHECK)"

echo "== 5. Opt-out: activar, persistir y quedar en el historial =="
CODE=$(HTTP "$BASE/api/account/email-optout" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{"optOut":true}')
assert_eq "activar opt-out" "$CODE" 200
grep -q '"emailOptOut":true' "$JTMP" && ok "estado activo en la respuesta" || bad "respuesta sin estado ($JTMP)"
CODE=$(HTTP "$BASE/api/account/email-optout" -H "Cookie: $CK_P")
grep -q '"emailOptOut":true' "$JTMP" && ok "persiste tras releer" || bad "no persistió"
ACT=$(PEO_ID="$PEO" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.PEO_ID}});const a=await p.activityLog.findFirst({where:{type:"email_optout",userId:u.id}});console.log(a?"ok":"no")})().finally(()=>p.$disconnect())')
[ "$ACT" = "ok" ] && ok "el cambio quedó en el historial de actividad" || bad "sin testigo de actividad"
CODE=$(HTTP "$BASE/api/account/email-optout" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{"optOut":"sí"}')
assert_eq "cuerpo inválido (strict zod)" "$CODE" 400

echo "== 6. El filtro central: app hermana intenta escribirle al peón =="
CODE=$(HTTP "$BASE/api/admin/aplicaciones" -X POST -H "Cookie: $CK_O" -H "$NOC" -d '{"name":"QA Priv","redirectUris":["http://localhost:9099/cb"]}')
KEY=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).emailKey ?? "")' 2>/dev/null)
echo "$KEY" | grep -qE '^atma_' && ok "app hermana registrada con clave email" || { bad "sin clave de app (code $CODE, body: $(head -c 200 "$JTMP"))"; exit 1; }
# -X POST EXPLÍCITO: en este entorno curl NO infiere el método desde -d. Y el
# cuerpo va por ARCHIVO (-d @): los payload con variables entre comillas dobles
# llegan partidos a través de la función (3 intentos 000 + un POST sin cuerpo).
BODY=/tmp/qa-priv-body.json
APPSEND() { curl -s -o "$JTMP" -w '%{http_code}' -X POST -H "Authorization: Bearer $KEY" -H "$NOC" -d "@$BODY" "$BASE/api/email/send"; }
SEND() { printf '%s' "$1" > "$BODY"; APPSEND; }
# 6a. TODOS los destinatarios en opt-out: el filtro corta ANTES del proveedor.
CODE=$(SEND "{\"to\":\"$PEO_EMAIL\",\"subject\":\"spam\",\"text\":\"x\"}")
assert_eq "destinatario en opt-out: rechazado" "$CODE" 502
grep -q 'correos desactivados' "$JTMP" && ok "el error es EL DE OPT-OUT (no el de sin proveedor)" || bad "error equivocado: $(head -c 200 "$JTMP")"
# 6b. Mixto: el filtro aparta al opt-out y deja pasar al otro (luego falla por
#     no haber proveedor configurado — se distingue por el 503).
CODE=$(SEND "{\"to\":[\"$PEO_EMAIL\",\"otro$STAMP@qa.test\"],\"subject\":\"x\",\"text\":\"x\"}")
assert_eq "mixto: el filtro NO bloquea a los demás" "$CODE" 503
grep -q 'no está configurado' "$JTMP" && ok "llegó al proveedor (sin proveedor = 503)" || bad "error inesperado: $(head -c 200 "$JTMP")"
# 6c. Nadie en opt-out: sin filtro, mismo camino de proveedor.
CODE=$(SEND "{\"to\":\"otro$STAMP@qa.test\",\"subject\":\"x\",\"text\":\"x\"}")
assert_eq "sin opt-out: envío intentado igual" "$CODE" 503

echo "== 7. Desactivar el bloqueo: vuelven a intentarse los envíos =="
CODE=$(HTTP "$BASE/api/account/email-optout" -X POST -H "Cookie: $CK_P" -H "$NOC" -d '{"optOut":false}')
assert_eq "desactivar opt-out" "$CODE" 200
CODE=$(SEND "{\"to\":\"$PEO_EMAIL\",\"subject\":\"x\",\"text\":\"x\"}")
assert_eq "el mismo destinatario ya pasa el filtro" "$CODE" 503
grep -q 'no está configurado' "$JTMP" && ok "el bloqueo ya no lo corta (fallo del proveedor, no del filtro)" || bad "el filtro seguiría cortando: $(head -c 200 "$JTMP")"

echo "== 8. Rate limit del export (5 por 10 min por IP) =="
HIT=0
for i in 1 2 3 4 5 6 7 8; do
  CODE=$(HTTP "$BASE/api/account/export" -X POST -H "Cookie: $CK_P" -o /dev/null)
  [ "$CODE" = 429 ] && { HIT=1; break; }
done
[ "$HIT" = 1 ] && ok "el cap anti-abuso aparece (429 tras 5)" || bad "nunca llegó al 429"

echo "== 9. Limpieza =="
PEO="$PEO" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.OWN]}}});const ids=us.map(u=>u.id);await p.depositTicket.deleteMany({where:{userId:{in:ids}}});await p.creditTransaction.deleteMany({where:{userId:{in:ids}}});await p.creditAccount.deleteMany({where:{userId:{in:ids}}});await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.recoveryCode.deleteMany({where:{userId:{in:ids}}});await p.oidcAuthorization.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1
CLEAN=$(node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();Promise.all([p.emailConfig.deleteMany({}),p.emailAppKey.deleteMany({}),p.paymentAppKey.deleteMany({}),p.oidcClient.deleteMany({}),p.oidcCode.deleteMany({}),p.oidcToken.deleteMany({}),p.oidcSigningKey.deleteMany({})]).then(()=>console.log("ok")).catch(()=>console.log("?")).finally(()=>p.$disconnect())')
[ "$CLEAN" = "ok" ] && ok "BD de QA limpia" || bad "limpieza incompleta"
pkill -f "standalone/server.js" 2>/dev/null
rm -f "$EXP" "$PNG" "$JTMP"

echo
if [ "$FAILED" = 0 ]; then
  echo "════════ RESULTADO: TODO EN ORDEN ════════"
else
  echo "════════ RESULTADO: $FAILED FALLOS ════════"
  exit 1
fi
