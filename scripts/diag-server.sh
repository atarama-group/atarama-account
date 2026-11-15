#!/usr/bin/env bash
# Diagnóstico del arranque del servidor standalone (para el audit).
cd /home/z/my-project
PAT='standalone/server[.]js'
pkill -f "$PAT" 2>/dev/null
for i in $(seq 1 20); do pgrep -f "$PAT" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
echo "--- postgres ---"
bash scripts/postgres.sh start 2>&1 | tail -1
bunx prisma db push --skip-generate >/dev/null 2>&1
echo "--- arranque del servidor (log en /tmp/srv-dbg.log) ---"
setsid nohup bun .next/standalone/server.js > /tmp/srv-dbg.log 2>&1 &
for i in $(seq 1 30); do curl -sf http://localhost:3000/api >/dev/null 2>&1 && { echo "SERVER RESPONDE tras ${i}s"; break; }; sleep 1; done
curl -sf http://localhost:3000/api >/dev/null 2>&1 || { echo "SERVER NO RESPONDE"; echo "--- log: ---"; tail -20 /tmp/srv-dbg.log; }
pkill -f "$PAT" 2>/dev/null
exit 0
