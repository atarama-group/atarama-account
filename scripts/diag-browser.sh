#!/usr/bin/env bash
# Reproducción manual del login por navegador de qa-admin (diagnóstico).
set -u
cd /home/z/my-project
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6)
ADM="dbg$STAMP"

bash scripts/postgres.sh start >/dev/null 2>&1; sleep 2
bunx prisma db push --skip-generate >/dev/null 2>&1
PAT='standalone/server[.]js'
pkill -f "$PAT" 2>/dev/null; for i in $(seq 1 20); do pgrep -f "$PAT" >/dev/null || break; sleep 0.5; done; sleep 1
set -a; . ./.env; set +a; . scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > /tmp/srv-dbg2.log 2>&1 &
for i in $(seq 1 30); do curl -sf localhost:3000/api >/dev/null 2>&1 && break; sleep 1; done

curl -s -o /dev/null -X POST localhost:3000/api/auth/register -H 'Content-Type: application/json' \
  -H "X-Forwarded-For: 10.14.1.1" -d "{\"username\":\"$ADM\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
ADM="$ADM" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();p.user.update({where:{username:process.env.ADM},data:{role:"admin"}}).then(()=>console.log("promovido")).finally(()=>p.$disconnect())'

echo "── pasos del navegador (como qa-admin) ──"
agent-browser cookies clear >/dev/null 2>&1
agent-browser open http://localhost:3000/ && agent-browser snapshot | head -5
agent-browser find role button click --name "Entrar" && echo "[botón Entrar clicado]"
agent-browser find label "Username" fill "$ADM" && echo "[username lleno]"
agent-browser find label "Contraseña" fill "$QA_PWD" && echo "[contraseña llena]"
agent-browser press Enter && echo "[enter]"
sleep 3
echo "── URL tras el enter ──"
agent-browser get url
agent-browser screenshot /tmp/dbg-login.png 2>/dev/null || true
echo "── limpieza ──"
ADM="$ADM" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.ADM}});if(u){await p.session.deleteMany({where:{userId:u.id}});await p.activityLog.deleteMany({where:{userId:u.id}});await p.user.delete({where:{id:u.id}})}console.log("ok")})().finally(()=>p.$disconnect())'
agent-browser close >/dev/null 2>&1
PAT2='standalone/server[.]js'; pkill -f "$PAT2" 2>/dev/null
exit 0
