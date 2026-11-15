#!/usr/bin/env bash
# ¿GET /api/auth/me con una sesión RECÓVOCA devuelve 401 o 500? (producción)
cd /home/z/my-project
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
STAMP=$(date +%s | tail -c 6); U="rev$STAMP"
bash scripts/postgres.sh start >/dev/null 2>&1; sleep 2
P='standalone/server[.]js'; pkill -f "$P" 2>/dev/null; for i in $(seq 1 20); do pgrep -f "$P" >/dev/null || break; sleep 0.5; done; sleep 1
set -a; . ./.env; set +a; . scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > /tmp/srv-dbg5.log 2>&1 &
for i in $(seq 1 30); do curl -sf localhost:3000/api >/dev/null 2>&1 && break; sleep 1; done
curl -s -o /dev/null -X POST localhost:3000/api/auth/register -H 'Content-Type: application/json' \
  -H "X-Forwarded-For: 10.17.1.1" -d "{\"username\":\"$U\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
CK1=$(curl -si -X POST localhost:3000/api/auth/login -H 'Content-Type: application/json' -H "X-Forwarded-For: 10.17.1.2" \
  -d "{\"username\":\"$U\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
CK2=$(curl -si -X POST localhost:3000/api/auth/login -H 'Content-Type: application/json' -H "X-Forwarded-For: 10.17.1.3" \
  -d "{\"username\":\"$U\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
echo "me con sesión 1 viva → $(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $CK1" localhost:3000/api/auth/me)"
# Cerrar TODAS las demás sesiones desde la sesión 1 (como la UI hace):
J=$(curl -s -H "Cookie: $CK1" localhost:3000/api/auth/sessions | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{const j=JSON.parse(d);const cur=j.current||j.sessions?.find(s=>s.current)?.id;const other=j.sessions?.find(s=>s.id!==cur)?.id;console.log(other||"")})')
echo "sesión ajena a cerrar: $J"
echo "DELETE sesión ajena → $(curl -s -o /dev/null -w '%{http_code}' -X DELETE -H "Cookie: $CK1" -H 'Content-Type: application/json' localhost:3000/api/auth/sessions -d "{\"sessionId\":\"$J\"}")"
echo "me con la sesión CERRADA → $(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $CK2" localhost:3000/api/auth/me)"
curl -s -H "Cookie: $CK2" localhost:3000/api/auth/me | head -c 200; echo
U="$U" node -e 'const{PrismaClient}=require("@prisma/client");const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:process.env.U}});if(u){await p.session.deleteMany({where:{userId:u.id}});await p.activityLog.deleteMany({where:{userId:u.id}});await p.user.delete({where:{id:u.id}})}console.log("limpio")})().finally(()=>p.$disconnect())' >/dev/null
pkill -f "$P" 2>/dev/null
exit 0
