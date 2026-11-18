#!/usr/bin/env bash
# QA LIBRO DE RECLAMACIONES VIRTUAL (D.S. 011-2011-PCM):
#  1. La página pública /reclamaciones muestra el cartel con los datos del
#     proveedor (RUC), la leyenda obligatoria de INDECOPI y el formulario.
#  2. El formulario público SIN sesión registra una hoja y devuelve el código
#     de constancia (correlativo); un DNI inválido da 400 con mensaje claro.
#  3. Rate limit: 4 presentaciones desde la misma IP → 429 en la cuarta.
#  4. El staff (owner) ve el libro en /api/admin/reclamaciones, el peón NO
#     (403) y sin sesión NO (401); responder marca el estado con fecha y
#     username, y la respuesta es legible después.
#  5. El pie de todas las páginas públicas y del panel enlaza el libro.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
FAILED=0
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=$((FAILED+1)); }
assert_eq() { [ "$2" = "$3" ] && ok "$1 ($2)" || bad "$1 (esperado $3, obtenido $2)"; }

QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
PEO="lr$STAMP" OWN="lra$STAMP"
JTMP=/tmp/qa-lr.json

HTTP() { curl -s -o "$JTMP" -w '%{http_code}' "${@:2}" "$1"; }
XFF() { echo "10.11.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"; }

REG() {
  local X="10.12.$((RANDOM % 200 + 10)).$((RANDOM % 200 + 10))"
  curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $X" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
  curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' \
    -H "X-Forwarded-For: $X" -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" \
    | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1
}
ROLE() { U="$1" R="$2" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.U},data:{role:process.env.R}}).then(()=>console.log("ok")).catch(()=>process.exit(1)).finally(()=>p.$disconnect())'; }

echo "== 0. Entorno =="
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

PEO="$PEO" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.reclamacion.deleteMany({where:{documento:'87654321'}});const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.OWN]}}});const ids=us.map(u=>u.id);await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1

echo "== 1. Página pública del libro =="
CODE=$(HTTP "$BASE/reclamaciones")
assert_eq "/reclamaciones responde" "$CODE" 200
grep -q '10713187548' "$JTMP" && ok "el cartel muestra el RUC del proveedor" || bad "cartel sin RUC"
grep -q 'INDECOPI' "$JTMP" && ok "muestra la leyenda obligatoria de INDECOPI" || bad "sin leyenda INDECOPI"
grep -q 'Libro de Reclamaciones' "$JTMP" && ok "título del libro presente" || bad "sin título"
CODE=$(HTTP "$BASE/")
grep -q 'href="/reclamaciones"' "$JTMP" && ok "el landing enlaza el libro" || bad "landing sin enlace al libro"
CODE=$(HTTP "$BASE/legal")
grep -q 'href="/reclamaciones"' "$JTMP" && ok "/legal enlaza el libro en su pie" || bad "legal sin enlace"
CODE=$(HTTP "$BASE/privacidad")
grep -q 'href="/reclamaciones"' "$JTMP" && ok "/privacidad enlaza el libro en su pie" || bad "privacidad sin enlace"
CODE=$(HTTP "$BASE/cookies")
grep -q 'href="/reclamaciones"' "$JTMP" && ok "/cookies enlaza el libro en su pie" || bad "cookies sin enlace"

echo "== 2. Presentación pública (sin sesión) =="
X=$(XFF)
CODE=$(HTTP "$BASE/api/reclamaciones" -X POST -H 'Content-Type: application/json' -H "X-Forwarded-For: $X" \
  -d '{"nombres":"Consumidor de Prueba QA","documento":"87654321","domicilio":"Jr. de la Union 123, Cusco","correo":"consumidor.qa@example.com","servicio":"Recarga de créditos vía Yape por 50 soles","monto":"50.00","descripcion":"Ayer hice una recarga de 50 soles y los créditos no aparecieron en mi cuenta ni en la app del grupo.","tipo":"reclamo"}')
assert_eq "presentación válida: 201" "$CODE" 201
CODIGO=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).codigo)')
PLAZO=$(node -e 'console.log(JSON.parse(require("fs").readFileSync("'$JTMP'","utf8")).plazoDias)')
[ -n "$CODIGO" ] && [ "$CODIGO" != "null" ] && ok "constancia con código correlativo (LR-$CODIGO)" || bad "sin código de constancia"
assert_eq "plazo del reclamo: 30 días calendario" "$PLAZO" 30
X=$(XFF)
CODE=$(HTTP "$BASE/api/reclamaciones" -X POST -H 'Content-Type: application/json' -H "X-Forwarded-For: $X" \
  -d '{"nombres":"Consumidor de Prueba QA","documento":"12","domicilio":"Jr. de la Union 123, Cusco","correo":"consumidor.qa@example.com","servicio":"Recarga","descripcion":"Esto es una descripción suficientemente larga para el validador.","tipo":"queja"}')
assert_eq "documento inválido: 400" "$CODE" 400
grep -q 'Documento inválido' "$JTMP" && ok "el 400 explica el problema del documento" || bad "mensaje sin detalle"

echo "== 3. Rate limit del formulario público =="
X="10.11.77.7"
for i in 1 2 3 4; do
  CODE=$(HTTP "$BASE/api/reclamaciones" -X POST -H 'Content-Type: application/json' -H "X-Forwarded-For: $X" \
    -d '{"nombres":"Spam de Prueba QA","documento":"87654321","domicilio":"Av. Spam 456","correo":"spam.qa@example.com","servicio":"Recarga de créditos","descripcion":"Descripción de prueba para el límite de frecuencia por IP.","tipo":"reclamo"}')
  [ "$i" = 4 ] && { assert_eq "cuarta presentación seguida desde la misma IP: 429" "$CODE" 429; }
done

echo "== 4. El libro en el panel (solo staff) =="
CODE=$(HTTP "$BASE/api/admin/reclamaciones")
assert_eq "sin sesión: 401" "$CODE" 401
CK_P=$(REG "$PEO") && [ -n "$CK_P" ] && ok "peón registrado" || bad "sin cookie peón"
CODE=$(HTTP "$BASE/api/admin/reclamaciones" -H "Cookie: $CK_P")
assert_eq "peón: 403" "$CODE" 403
CK_O=$(REG "$OWN") && [ -n "$CK_O" ] && ok "owner registrado" || bad "sin cookie owner"
ROLE "$OWN" owner >/dev/null && ok "owner promovido" || bad "promoción owner"
CODE=$(HTTP "$BASE/api/admin/reclamaciones" -H "Cookie: $CK_O")
assert_eq "owner ve el libro: 200" "$CODE" 200
grep -q "\"id\":$CODIGO" "$JTMP" && grep -q 'Consumidor de Prueba QA' "$JTMP" && ok "la hoja presentada aparece en el libro" || bad "hoja no visible para el staff"
CODE=$(HTTP "$BASE/panel/admin/reclamaciones" -H "Cookie: $CK_O")
assert_eq "vista del panel: 200" "$CODE" 200
HTTP "$BASE/panel/admin/reclamaciones" -H "Cookie: $CK_P" >/dev/null
# Next responde 200 con un shell de redirección SIN contenido de la vista:
# lo que importa es que el HTML del peón no lleva NINGÚN dato del libro (los
# datos viajan solo por la API, que le da 403 — probado arriba).
grep -q 'Libro de Reclamaciones' "$JTMP" && bad "el peón VIO contenido del libro" || ok "el peón NO ve la vista admin (shell de redirección sin datos)"
CODE=$(HTTP "$BASE/api/admin/reclamaciones" -X POST -H 'Content-Type: application/json' -H "Cookie: $CK_O" \
  -d "{\"id\":$CODIGO,\"respuesta\":\"Verificamos en el libro contable y tu recarga fue acreditada el mismo día. Adjuntamos la referencia. Si aún no la ves, abre un ticket de soporte.\"}")
assert_eq "responder hoja: 200" "$CODE" 200
CODE=$(HTTP "$BASE/api/admin/reclamaciones" -H "Cookie: $CK_O")
grep -q '"estado":"respondido"' "$JTMP" && grep -q "$OWN" "$JTMP" && ok "la respuesta queda anotada con estado y username" || bad "respuesta no registrada"
CODE=$(HTTP "$BASE/api/admin/reclamaciones" -X POST -H 'Content-Type: application/json' -H "Cookie: $CK_P" \
  -d "{\"id\":$CODIGO,\"respuesta\":\"Intento de respuesta del peón que debe ser rechazado.\"}")
assert_eq "peón no puede responder: 403" "$CODE" 403

echo "== 4b. Cobertura de auditoría v6.6: la hoja CON sesión queda en el historial =="
# IP fresca: el límite público es 3/hora por IP y la sección 3 agotó la suya.
X="10.11.77.8"
CODE=$(HTTP "$BASE/api/reclamaciones" -X POST -H 'Content-Type: application/json' -H "X-Forwarded-For: $X" -H "Cookie: $CK_O" \
  -d '{"nombres":"Owner de Prueba QA","documento":"87654321","domicilio":"Jr. de la Union 123, Cusco","correo":"consumidor.qa@example.com","servicio":"Recarga de créditos vía Yape por 50 soles","monto":"50.00","descripcion":"Descripción suficientemente larga para el validador del libro de reclamaciones virtual.","tipo":"queja"}')
assert_eq "presentación CON sesión: 201" "$CODE" 201
HTTP "$BASE/api/auth/activity" -H "Cookie: $CK_O"
grep -q 'reclamacion_created' "$JTMP" && ok "el historial del usuario registra reclamacion_created" || bad "sin evento reclamacion_created"
grep -q 'queja' "$JTMP" && ok "el detalle nombra el tipo de hoja y su plazo" || bad "detalle sin el tipo de hoja"

echo "== 5. Limpieza =="
PEO="$PEO" OWN="$OWN" node -e "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{await p.reclamacion.deleteMany({where:{documento:'87654321'}});const us=await p.user.findMany({where:{username:{in:[process.env.PEO,process.env.OWN]}}});const ids=us.map(u=>u.id);await p.activityLog.deleteMany({where:{userId:{in:ids}}});await p.session.deleteMany({where:{userId:{in:ids}}});await p.user.deleteMany({where:{id:{in:ids}}});console.log('ok')})().finally(()=>p.\$disconnect())" >/dev/null 2>&1
pkill -f "standalone/server.js" 2>/dev/null
rm -f "$JTMP"

echo
if [ "$FAILED" = 0 ]; then
  echo "════════ RESULTADO: TODO EN ORDEN ════════"
else
  echo "════════ RESULTADO: $FAILED FALLOS ════════"
  exit 1
fi
