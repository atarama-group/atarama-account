#!/usr/bin/env bash
# Reproducir ui_login de qa-env.sh tal cual la suite lo llama.
set -u
cd /home/z/my-project
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6); U="uil$STAMP"
bash scripts/postgres.sh start >/dev/null 2>&1; sleep 2
P='standalone/server[.]js'; pkill -f "$P" 2>/dev/null; for i in $(seq 1 20); do pgrep -f "$P" >/dev/null || break; sleep 0.5; done; sleep 1
set -a; . ./.env; set +a; . scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > /tmp/srv-dbg6.log 2>&1 &
for i in $(seq 1 30); do curl -sf localhost:3000/api >/dev/null 2>&1 && break; sleep 1; done
curl -s -o /dev/null -X POST localhost:3000/api/auth/register -H 'Content-Type: application/json' \
  -H "X-Forwarded-For: 10.18.1.1" -d "{\"username\":\"$U\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
BASE=http://localhost:3000
if ui_login "$U" "$QA_PWD"; then
  echo "UI_LOGIN OK → $(agent-browser get url)"
else
  echo "UI_LOGIN FALLÓ → $(agent-browser get url)"
  agent-browser snapshot 2>&1 | head -8
fi
U="$U" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.U}});if(u){await p.session.deleteMany({where:{userId:u.id}});await p.activityLog.deleteMany({where:{userId:u.id}});await p.user.delete({where:{id:u.id}})}console.log("limpio")})().finally(()=>p.$disconnect())'
agent-browser close >/dev/null 2>&1
pkill -f "$P" 2>/dev/null
exit 0
