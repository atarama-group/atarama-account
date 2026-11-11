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

echo "== me con cookie: GET /api/auth/me =="
curl -s -b "$JAR" -w '\nHTTP %{http_code}\n' "$BASE/api/auth/me"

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

echo "== limpieza: borra el usuario de prueba =="
bash scripts/with-env.sh bunx prisma db execute --schema prisma/schema.prisma --stdin <<SQL
DELETE FROM "User" WHERE username = '$USER';
SQL
echo "usuario $USER eliminado"

echo "SMOKE TEST OK"
