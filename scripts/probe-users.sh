#!/usr/bin/env bash
# Sonda de diagnóstico (v6.2): levanta el standalone, entra como owner por API
# y muestra cómo responde el listado de usuarios. Solo diagnóstico.
set -u
cd /home/z/my-project
pkill -f "next dev" 2>/dev/null; pkill -f "next-server" 2>/dev/null
pkill -f "standalone/server.js" 2>/dev/null
sleep 2
bash scripts/postgres.sh start >/dev/null 2>&1
set -a; . ./.env; set +a
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > /tmp/probe-server.log 2>&1 &
for i in $(seq 1 40); do curl -sf --max-time 1 http://localhost:3000/api >/dev/null 2>&1 && break; sleep 1; done
CK=$(curl -si -X POST http://localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d "{\"username\":\"qaown89396\",\"password\":\"Hr8#KwTz!4Nm\$Lq9Vb2&\",\"acepta_terminos\":true}" \
  | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
echo "cookie: ${CK:0:24}..."
curl -s -H "Cookie: $CK" "http://localhost:3000/api/admin/users?pageSize=20" \
  | node -e 'let d="";process.stdin.on("data",c=>d+=c).on("end",()=>{try{const j=JSON.parse(d);console.log("users pág1:",j.users?.length,"total:",j.total,"pages:",j.pages,"| primeros:",j.users?.slice(0,5).map(u=>u.username+"/"+u.role+"/edit="+u.canEdit).join(", "))}catch(e){console.log("no-JSON:",d.slice(0,150))}})'
