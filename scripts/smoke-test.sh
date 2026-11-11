#!/usr/bin/env bash
# Atarama Account — smoke test del build standalone contra la BD real (Neon).
# Uso: bash scripts/smoke-test.sh   (requiere .env con DATABASE_URL y AUTH_SECRET)
set -euo pipefail
cd "$(dirname "$0")/.."

PORT=3123
BASE="http://127.0.0.1:$PORT"
LOG=/tmp/standalone-test.log
JAR=/tmp/smoke-cookies.txt
USER="smoketest$RANDOM"
PASS='K9m#pQ2v$Xw7!zRd'

rm -f "$JAR"

set -a; . ./.env; set +a
PORT=$PORT node .next/standalone/server.js > "$LOG" 2>&1 &
SRV=$!
trap 'kill $SRV 2>/dev/null || true' EXIT

echo "== esperando servidor =="
for i in $(seq 1 40); do
  if curl -s -o /dev/null "$BASE/api"; then break; fi
  sleep 0.5
  if [ "$i" = 40 ]; then echo "FALLO: el servidor no arrancó"; cat "$LOG"; exit 1; fi
done

echo "== health: GET /api =="
curl -s "$BASE/api"; echo

echo "== landing: GET / =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' "$BASE/")
echo "HTTP $CODE (esperado 200)"

echo "== register: POST /api/auth/register ($USER) =="
REG=$(curl -s -c "$JAR" -w '\n%{http_code}' -X POST "$BASE/api/auth/register" \
  -H 'content-type: application/json' \
  -d "{\"username\":\"$USER\",\"password\":\"$PASS\"}")
BODY=$(echo "$REG" | head -n 1); CODE=$(echo "$REG" | tail -n 1)
echo "HTTP $CODE $BODY"
[ "$CODE" = "201" ] || { echo "FALLO en register"; exit 1; }

echo "== me con cookie: GET /api/auth/me (rol esperado: user) =="
ME=$(curl -s -b "$JAR" -w '\nHTTP %{http_code}' "$BASE/api/auth/me")
echo "$ME"
echo "$ME" | grep -q '"role":"user"' || { echo "FALLO: el rol debería ser user"; exit 1; }

echo "== login: POST /api/auth/login =="
LOGIN=$(curl -s -c "$JAR" -w '\n%{http_code}' -X POST "$BASE/api/auth/login" \
  -H 'content-type: application/json' \
  -d "{\"username\":\"$USER\",\"password\":\"$PASS\"}")
echo "$LOGIN"

echo "== logout: POST /api/auth/logout =="
curl -s -b "$JAR" -c "$JAR" -w '\nHTTP %{http_code}\n' -X POST "$BASE/api/auth/logout"

echo "== me tras logout (esperado 401) =="
curl -s -b "$JAR" -o /dev/null -w 'HTTP %{http_code}\n' "$BASE/api/auth/me"

echo "== registro duplicado (esperado 409) =="
curl -s -w '\nHTTP %{http_code}\n' -X POST "$BASE/api/auth/register" \
  -H 'content-type: application/json' \
  -d "{\"username\":\"$USER\",\"password\":\"$PASS\"}"

echo "== register con contraseña débil (esperado 400) =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/register" \
  -H 'content-type: application/json' \
  -d "{\"username\":\"debil$RANDOM\",\"password\":\"abc\"}")
echo "HTTP $CODE"
[ "$CODE" = "400" ] || { echo "FALLO: una contraseña débil debería rechazarse con 400"; exit 1; }

echo "== register con contraseña que contiene el username (esperado 400) =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/register" \
  -H 'content-type: application/json' \
  -d "{\"username\":\"$USER\",\"password\":\"${USER}Aa1!\"}")
echo "HTTP $CODE"
[ "$CODE" = "400" ] || { echo "FALLO: una contraseña con el username debería rechazarse con 400"; exit 1; }

echo "== register admin (esperado 201 + rol owner) =="
ADMIN_CREATED=0
ADMIN=$(curl -s -c "$JAR" -w '\n%{http_code}' -X POST "$BASE/api/auth/register" \
  -H 'content-type: application/json' \
  -d '{"username":"admin","password":"'"$PASS"'"}')
ACODE=$(echo "$ADMIN" | tail -n 1)
echo "HTTP $ACODE $(echo "$ADMIN" | head -n 1)"
if [ "$ACODE" = "201" ]; then
  ADMIN_CREATED=1
  ME=$(curl -s -b "$JAR" "$BASE/api/auth/me")
  echo "$ME"
  echo "$ME" | grep -q '"role":"owner"' || { echo "FALLO: admin debería nacer owner"; exit 1; }
else
  echo "(admin ya existe en esta BD: se omite la comprobación de rol owner)"
fi

echo "== limpieza: borra los usuarios de prueba =="
SQL="DELETE FROM \"User\" WHERE username = '$USER';"
if [ "$ADMIN_CREATED" = "1" ]; then
  SQL="$SQL
DELETE FROM \"User\" WHERE username = 'admin';"
fi
bash scripts/with-env.sh bunx prisma db execute --schema prisma/schema.prisma --stdin <<SQL
$SQL
SQL
echo "usuarios de prueba eliminados"

echo "SMOKE TEST OK"
