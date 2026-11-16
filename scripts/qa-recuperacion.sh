#!/usr/bin/env bash
# QA del SISTEMA DE RECUPERACIÓN DE CUENTA (v6.4): «¿Olvidaste tu contraseña?»
# + verificación de correo + canje del token por contraseña nueva.
#
# Cobertura:
#   1. forgot-password de una cuenta SIN correo        → 200 genérico + token NO creado
#   2. PATCH /api/profile fija el correo                → código generado (fila en BD)
#   3. verificación del código                          → emailVerifiedAt sellado
#   4. forgot-password de cuenta CON correo verificado  → 200 + token creado
#   5. canje del token por contraseña nueva             → 200, sesiones cerradas
#      (la cookie vieja → 401) y login con la NUEVA ✓ / la vieja ✗
#   6. token de un solo uso (segunda canje → 400) y token inventado → 400
#   7. respuesta genérica idéntica: cuenta existente con correo vs usuario
#      inexistente (no enumeración)
#   8. correo SIN verificar NO recibe token; con opt-out SÍ (transaccional)
#
# El token/código crudo solo viaja por el correo (aquí no hay proveedor), así
# que la suite INSERTA sus propios valores de prueba con el mismo esquema de
# hash (sha256) que el producto — prueba el canje y la verificación de verdad.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
NEW_PWD='Nueva!Clave2026x'
A="qarec$(date +%s | tail -c 5)"
B="qarecb$(date +%s | tail -c 5)"

echo "== 0. Postgres + servidor standalone (build reciente) =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
pkill -f "standalone/server.js" 2>/dev/null; pkill -f "bun server.js" 2>/dev/null; pkill -f next-server 2>/dev/null; pkill -f "next dev" 2>/dev/null
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 || break; sleep 0.5; done
sleep 1
set -a; . ./.env; set +a
. scripts/qa-env.sh
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
READY=0
for i in $(seq 1 30); do curl -sf "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -5 server.log; exit 1; }

# Helper: operaciones directas de BD (prisma) para sembrar tokens/códigos de
# prueba con el MISMO esquema de hash que usa el producto (recovery.ts).
dbn() { node --env-file=.env -e "$1"; }

echo "== 1. Cuentas de prueba =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' -d "{\"username\":\"$A\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = "201" ] && ok "usuario A ($A) registrado" || { bad "registro A HTTP $CODE"; exit 1; }
CK_A=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$A\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_A" ] && ok "sesión A capturada" || { bad "sin cookie de A"; exit 1; }
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/register" -H 'Content-Type: application/json' -d "{\"username\":\"$B\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = "201" ] && ok "usuario B ($B) registrado" || { bad "registro B HTTP $CODE"; exit 1; }
CK_B=$(curl -si -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$B\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i '^set-cookie' | head -1 | sed 's/^[Ss]et-[Cc]ookie: //' | cut -d';' -f1)
[ -n "$CK_B" ] && ok "sesión B capturada" || { bad "sin cookie de B"; exit 1; }

echo "== 2. forgot SIN correo: genérico y SIN token =="
MSG_NOEMAIL=$(curl -s -X POST "$BASE/api/auth/forgot-password" -H 'Content-Type: application/json' -d "{\"identifier\":\"$A\"}")
echo "$MSG_NOEMAIL" | grep -q '"ok":true' && ok "respuesta ok genérica" || bad "respuesta rara: $MSG_NOEMAIL"
N=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$A'}}).then(async u=>{const n=await p.passwordResetToken.count({where:{userId:u.id}});console.log(n)}).finally(()=>p.\$disconnect())")
[ "$N" = "0" ] && ok "sin correo: token NO creado" || bad "token creado sin correo: $N"

echo "== 3. Agregar correo + verificar (código de la suite) =="
EMAIL_A="qa.rec.$(date +%s)@atarama.test"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X PATCH "$BASE/api/profile" -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_A\"}")
[ "$CODE" = "200" ] && ok "PATCH /api/profile fija el correo" || bad "PATCH correo HTTP $CODE"
# El código crudo solo viaja por el correo: la suite siembra el suyo con el
# mismo hash sha256 del producto y confirma la verificación real.
dbn "const{createHash}=require('crypto');const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:'$A'}});await p.emailVerificationToken.deleteMany({where:{userId:u.id}});await p.emailVerificationToken.create({data:{userId:u.id,email:'$EMAIL_A',codeHash:createHash('sha256').update('543210').digest('hex'),expiresAt:new Date(Date.now()+600000)}});console.log('sembrado')})().catch(e=>{console.error(e.message);process.exit(1)}).finally(()=>p.\$disconnect())" >/dev/null 2>&1
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/profile/email/verify" -H "Cookie: $CK_A" -H 'Content-Type: application/json' -d '{"code":"543210"}')
[ "$CODE" = "200" ] && ok "código confirmado → verificación" || bad "verify HTTP $CODE"
V=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$A'},select:{email:true,emailVerifiedAt:true}}).then(u=>console.log(u.email+'|'+(u.emailVerifiedAt?'si':'no'))).finally(()=>p.\$disconnect())")
echo "$V" | grep -q "$EMAIL_A|si" && ok "emailVerifiedAt sellado ($V)" || bad "verificación no quedó: $V"

echo "== 4. forgot CON correo verificado: token creado + respuesta genérica =="
MSG_A=$(curl -s -X POST "$BASE/api/auth/forgot-password" -H 'Content-Type: application/json' -d "{\"identifier\":\"$A\"}")
N=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$A'}}).then(async u=>{const n=await p.passwordResetToken.count({where:{userId:u.id}});console.log(n)}).finally(()=>p.\$disconnect())")
[ "$N" = "1" ] && ok "token de reset creado (1 vivo por cuenta)" || bad "tokens: $N"
# No enumeración: la respuesta del usuario SIN cuenta es IDÉNTICA letra por letra.
MSG_FANTasma=$(curl -s -X POST "$BASE/api/auth/forgot-password" -H 'Content-Type: application/json' -d '{"identifier":"no-existo-qa-xyz"}')
[ "$MSG_A" = "$MSG_FANTasma" ] && ok "respuesta idéntica a la de un usuario inexistente" || bad "respuestas difieren (¿enumeración?)"

echo "== 5. correo SIN verificar NO recibe token; opt-out SÍ (transaccional) =="
EMAIL_B="qa.recb.$(date +%s)@atarama.test"
curl -s -o /dev/null -X PATCH "$BASE/api/profile" -H "Cookie: $CK_B" -H 'Content-Type: application/json' -d "{\"email\":\"$EMAIL_B\"}"
curl -s -o /dev/null -X POST "$BASE/api/auth/forgot-password" -H 'Content-Type: application/json' -d "{\"identifier\":\"$B\"}"
N=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$B'}}).then(async u=>{const n=await p.passwordResetToken.count({where:{userId:u.id}});console.log(n)}).finally(()=>p.\$disconnect())")
[ "$N" = "0" ] && ok "sin verificar: token NO creado" || bad "token sin verificar: $N"
dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$B'}}).then(u=>p.user.update({where:{id:u.id},data:{emailVerifiedAt:new Date(),emailOptOut:true}})).then(()=>console.log('optout')).finally(()=>p.\$disconnect())" >/dev/null 2>&1
curl -s -o /dev/null -X POST "$BASE/api/auth/forgot-password" -H 'Content-Type: application/json' -d "{\"identifier\":\"$B\"}"
N=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$B'}}).then(async u=>{const n=await p.passwordResetToken.count({where:{userId:u.id}});console.log(n)}).finally(()=>p.\$disconnect())")
[ "$N" = "1" ] && ok "opt-out: el reset (transaccional) SÍ llega" || bad "opt-out bloqueó el reset: $N"

echo "== 6. Canje: token de la suite → contraseña nueva + sesiones cerradas =="
RAW="qatoken-$(date +%s)-0123456789abcdef"
dbn "const{createHash}=require('crypto');const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$A'}}).then(u=>p.passwordResetToken.deleteMany({where:{userId:u.id}})).then(()=>p.user.findUnique({where:{username:'$A'}})).then(u=>p.passwordResetToken.create({data:{userId:u.id,tokenHash:createHash('sha256').update('$RAW').digest('hex'),expiresAt:new Date(Date.now()+1800000)}})).then(()=>console.log('sembrado')).finally(()=>p.\$disconnect())" >/dev/null 2>&1
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/reset-password" -H 'Content-Type: application/json' -d "{\"token\":\"$RAW\",\"newPassword\":\"$NEW_PWD\"}")
[ "$CODE" = "200" ] && ok "canje 200" || bad "canje HTTP $CODE"
ME=$(curl -s -o /dev/null -w '%{http_code}' -H "Cookie: $CK_A" "$BASE/api/auth/me")
[ "$ME" = "401" ] && ok "sesión vieja cerrada (401)" || bad "sesión vieja sigue viva: $ME"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$A\",\"password\":\"$NEW_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = "200" ] && ok "login con la NUEVA contraseña" || bad "login nueva HTTP $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/login" -H 'Content-Type: application/json' -d "{\"username\":\"$A\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
[ "$CODE" = "401" ] && ok "la VIEJA contraseña ya no entra" || bad "la vieja entró: $CODE"

echo "== 7. Un solo uso + token inventado =="
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/reset-password" -H 'Content-Type: application/json' -d "{\"token\":\"$RAW\",\"newPassword\":\"$NEW_PWD\"}")
[ "$CODE" = "400" ] && ok "re-canje del mismo token → 400" || bad "token reutilizable: $CODE"
CODE=$(curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/reset-password" -H 'Content-Type: application/json' -d '{"token":"qatoken-falso-0000000000000000000","newPassword":"'$NEW_PWD'"}')
[ "$CODE" = "400" ] && ok "token inventado → 400" || bad "token falso: $CODE"

echo "== 8. Evento en el historial =="
N=$(dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.findUnique({where:{username:'$A'}}).then(async u=>{const n=await p.activityLog.count({where:{userId:u.id,type:'password_reset'}});console.log(n)}).finally(()=>p.\$disconnect())")
[ "$N" -ge 1 ] && ok "password_reset en ActivityLog" || bad "sin evento password_reset"

echo "== limpieza =="
dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.deleteMany({where:{OR:[{username:'$A'},{username:'$B'}]}}).then(r=>console.log('limpio:'+r.count)).finally(()=>p.\$disconnect())" 2>/dev/null | tail -1
ok "usuarios de prueba eliminados"

echo ""
if [ "$FAILED" = "0" ]; then
  echo "══ RESULTADO: TODO-BIEN ══"
else
  echo "══ RESULTADO: HAY-FALLOS ══"
  exit 1
fi
