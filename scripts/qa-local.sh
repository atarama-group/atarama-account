#!/usr/bin/env bash
# QA local — Postgres embebido + suite indicada. La BD de Neon (prod) nunca se toca.
# Uso: bash scripts/qa-local.sh scripts/qa-sesiones.sh
set -u
cd /home/z/my-project

pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null
pkill -f qa-db-daemon 2>/dev/null
sleep 1

setsid node scripts/qa-db-daemon.mjs > /tmp/qa/qa-db.log 2>&1 &
UP=0
for i in $(seq 1 60); do
  if node -e 'const pg=require("pg"); const c=new pg.Client({host:"127.0.0.1",port:5433,user:"postgres",password:"postgres",database:"atarama_qa"}); c.connect().then(async()=>{await c.end(); process.exit(0);}).catch(()=>process.exit(1));' 2>/dev/null; then
    UP=1; break
  fi
  sleep 1
done
[ "$UP" = 1 ] && echo "✅ postgres embebido arriba" || { echo "❌ postgres no arrancó"; cat /tmp/qa/qa-db.log | tail -5; exit 1; }

cat > .env <<'EOF'
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/atarama_qa"
AUTH_SECRET="qa-local-secret-solo-para-pruebas-32bytes"
EOF

# El sandbox hereda un DATABASE_URL=file:... que pisa el .env en el CLI de
# Prisma: se exporta la URL local explícitamente para el db push.
DATABASE_URL="postgresql://postgres:postgres@127.0.0.1:5433/atarama_qa" bunx prisma db push --skip-generate >/dev/null 2>&1 && echo "✅ schema aplicado"

bash "$1"
RC=$?

pkill -f qa-db-daemon 2>/dev/null
pkill -f "next dev" 2>/dev/null; pkill -f next-server 2>/dev/null
exit $RC
