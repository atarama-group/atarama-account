#!/usr/bin/env bash
# QA E2E — ELIMINAR CUENTA (Zona de peligro): DELETE /api/profile/account.
# Verifica los candados (rol staff bloqueado, contraseña, step-up con 2FA),
# el borrado TOTAL de rastros (usuario, saldo, libro, comprobantes con imagen,
# códigos de recuperación, historial, sesiones) y que el username queda libre.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
PASS=0; FAIL=0
ok()  { echo "OK  - $1"; PASS=$((PASS+1)); }
bad() { echo "FAIL- $1"; FAIL=$((FAIL+1)); }
NOC='Content-Type: application/json'
JAR=/tmp/qa-del-jar; JAR2=/tmp/qa-del-jar2; JAR3=/tmp/qa-del-jar3
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
DELU="del$RANDOM" DEL2="del2$RANDOM" DELA="dela$RANDOM" DELW="delw$RANDOM"

# Código TOTP vigente para un secreto base32 (otpauth, la lib del server)
totp() { node -e "const {TOTP}=require('otpauth'); console.log(new TOTP({secret:process.argv[1],digits:6,period:30,algorithm:'SHA1'}).generate())" "$1" 2>/dev/null; }
jq_get() { echo "$1" | node -e 'let s="";process.stdin.on("data",d=>s+=d).on("end",async()=>{const d=JSON.parse(s);const v=d[process.argv[1]];console.log(v===undefined?"":String(v))})' "$2" 2>/dev/null; }

# Valor de una columna / conteo en la BD
dbq() { bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
await c.connect();
const r = await c.query(process.argv[1]);
console.log(r.rows[0] ? String(Object.values(r.rows[0])[0]) : "");
await c.end();' "$1" 2>/dev/null; }

cleanup() {
  bun -e '
import fs from "fs";
const url = fs.readFileSync(".env","utf8").match(/DATABASE_URL=(.*)/)[1].trim().replace(/^\"|\"$/g,"");
const { Client } = require("pg");
const c = new Client({ connectionString: url });
try {
  await c.connect();
  const names = process.argv.at(-1).split(",");
  await c.query(`DELETE FROM "DepositTicket" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [names]);
  await c.query(`DELETE FROM "CreditTransaction" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [names]);
  await c.query(`DELETE FROM "CreditAccount" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [names]);
  await c.query(`DELETE FROM "Session" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [names]);
  await c.query(`DELETE FROM "ActivityLog" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [names]);
  await c.query(`DELETE FROM "RecoveryCode" WHERE "userId" IN (SELECT id FROM "User" WHERE username = ANY($1))`, [names]);
  await c.query(`DELETE FROM "User" WHERE username = ANY($1)`, [names]);
  await c.end();
} catch (e) { console.log("cleanup:", e.message); await c.end().catch(()=>{}); }
' "$DELU,$DEL2,$DELA,$DELW"
}

echo "== 0. Entorno: postgres + servidor standalone =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
bunx prisma db push --skip-generate >/dev/null 2>&1 || true
cleanup   # restos de una corrida anterior muerta a mitad
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
set -a; . ./.env; set +a
. scripts/qa-env.sh
# La recarga externa (Yape) se activa con YAPE_PHONE en el entorno del
# SERVIDOR: sin ella el endpoint de depósitos responde 403 «La recarga
# externa no está disponible» y el escenario del comprobante es imposible.
# El sandbox puede reescribir el .env raíz sin esta variable (hallazgo v5.5),
# así que la suite se la da a sí misma — el mismo teléfono de qa-deposits.
export YAPE_PHONE=951213845
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server arriba" || { bad "server no arranca"; tail -20 server.log; exit 1; }

# ══ 1. Escenario con rastros ═══════════════════════════════════════════════════
curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" -d "{\"username\":\"$DELU\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -d "{\"username\":\"$DELU\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" -c "$JAR"
# Saldo + libro + comprobante pendiente: rastros de dinero e imágenes
UID1=$(dbq "SELECT id FROM \"User\" WHERE username='$DELU'")
dbq "INSERT INTO \"CreditAccount\" (id,\"userId\",\"balanceCents\", \"createdAt\",\"updatedAt\") VALUES (gen_random_uuid()::text,'$UID1',1500,now(),now())" >/dev/null
dbq "INSERT INTO \"CreditTransaction\" (id,\"userId\",type,status,\"amountCents\",\"sourceApp\",detail,\"createdAt\") VALUES (gen_random_uuid()::text,'$UID1','recharge','confirmed',1500,'QA delete','saldo de prueba',now())" >/dev/null
printf 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==' | base64 -d > /tmp/qa-del.png
DC=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/credits/deposits" -b "$JAR" -F "image=@/tmp/qa-del.png" -F "description=por borrar")
[ "$DC" = 201 ] && ok "escenario: saldo + libro + comprobante pendiente" || bad "escenario: upload $DC"
TICKETS=$(dbq "SELECT count(*) FROM \"DepositTicket\" WHERE \"userId\"='$UID1'")
[ "$TICKETS" = 1 ] && ok "escenario: 1 ticket en BD" || bad "escenario: tickets=$TICKETS"

# ══ 2. Candados ════════════════════════════════════════════════════════════════
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JAR" "$BASE/api/profile/account")
[ "$C" = 400 ] && ok "sin contraseña → 400 (cuerpo inválido)" || bad "sin password: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JAR" -H "$NOC" "$BASE/api/profile/account" -d '{"password":"Mala!Clave1","acepta_terminos":true}')
[ "$C" = 400 ] && ok "contraseña errónea → 400" || bad "pass mala: $C"

# Staff: no se autodesaparece
curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" -d "{\"username\":\"$DELA\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
dbq "UPDATE \"User\" SET role='admin' WHERE username='$DELA'" >/dev/null
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -d "{\"username\":\"$DELA\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" -c "$JAR3"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JAR3" -H "$NOC" "$BASE/api/profile/account" -d "{\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$C" = 403 ] && ok "un admin NO puede eliminar su cuenta desde el panel → 403" || bad "staff: $C"

# ══ 3. Con 2FA: el paso más sensible exige el segundo factor ══════════════════
curl -s -o /dev/null -X POST "$BASE/api/auth/register" -H "$NOC" -d "{\"username\":\"$DEL2\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
curl -s -o /dev/null -X POST "$BASE/api/auth/login" -H "$NOC" -d "{\"username\":\"$DEL2\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" -c "$JAR2"
SETUP=$(curl -s -X POST -b "$JAR2" "$BASE/api/auth/2fa/setup")
SEC=$(jq_get "$SETUP" secret)
T=$(totp "$SEC")
curl -s -o /dev/null -X POST -b "$JAR2" -H "$NOC" "$BASE/api/auth/2fa/enable" -d "{\"code\":\"$T\"}"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JAR2" -H "$NOC" "$BASE/api/profile/account" -d "{\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$C" = 403 ] && ok "cuenta con 2FA: eliminar SIN código → 403" || bad "2fa sin código: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X DELETE -b "$JAR2" -H "$NOC" "$BASE/api/profile/account" -d "{\"password\":\"$QA_PWD\",\"code\":\"000006\"}")
[ "$C" = 403 ] && ok "código erróneo → 403" || bad "2fa código malo: $C"
UID2=$(dbq "SELECT id FROM \"User\" WHERE username='$DEL2'")
dbq "INSERT INTO \"CreditAccount\" (id,\"userId\",\"balanceCents\",\"createdAt\",\"updatedAt\") VALUES (gen_random_uuid()::text,'$UID2',700,now(),now())" >/dev/null
D=$(curl -s -X DELETE -b "$JAR2" -H "$NOC" "$BASE/api/profile/account" -d "{\"password\":\"$QA_PWD\",\"code\":\"$T\"}")
echo "$D" | grep -q '"ok":true' && ok "contraseña + TOTP → eliminada" || bad "delete final: $D"

# ══ 4. TODO rastro desaparece ══════════════════════════════════════════════════
GONE=1
for t in "User" "Session" "ActivityLog" "RecoveryCode" "CreditAccount" "CreditTransaction" "DepositTicket" "OidcToken" "OidcCode" "OidcAuthorization"; do
  # La tabla User usa id como PK; el resto, userId.
  if [ "$t" = "User" ]; then W="id='$UID2'"; else W="\"userId\"='$UID2'"; fi
  N=$(dbq "SELECT count(*) FROM \"$t\" WHERE $W")
  if [ -z "$N" ]; then bad "consulta de $t falló"; GONE=0; continue; fi
  [ "$N" != 0 ] && { bad "quedan $N filas de $t"; GONE=0; }
done
[ "$GONE" = 1 ] && ok "borrado total: User/Sesiones/Actividad/Recovery/Créditos/Libro/Tickets/OIDC = 0 filas" || true

# La cookie quedó muerta y el username libre
C=$(curl -s -o /dev/null -w '%{http_code}' -b "$JAR2" "$BASE/api/auth/me")
[ "$C" = 401 ] && ok "la cookie del eliminado ya no sirve → 401" || bad "me post-delete: $C"
C=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/register" -H "$NOC" -d "{\"username\":\"$DEL2\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$C" = 201 ] && ok "el username queda libre para re-registro" || bad "re-registro: $C"

# ══ 5. El usuario SIN 2FA también borra todo (flujo básico) ═══════════════════
D=$(curl -s -X DELETE -b "$JAR" -H "$NOC" "$BASE/api/profile/account" -d "{\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
echo "$D" | grep -q '"ok":true' && ok "sin 2FA: contraseña sola → eliminada" || bad "delete sin 2fa: $D"
N=$(dbq "SELECT count(*) FROM \"DepositTicket\" WHERE \"userId\"='$UID1'")
[ "$N" = 0 ] && ok "el comprobante con imagen desapareció de la BD" || bad "ticket residual: $N"

rm -f /tmp/qa-del.png
cleanup
agent-browser close >/dev/null 2>&1
pkill -f "standalone/server.js" 2>/dev/null; pkill -f next-server 2>/dev/null

echo ""
echo "════════ RESULTADO: $PASS PASS / $FAIL FAIL ════════"
exit $FAIL
