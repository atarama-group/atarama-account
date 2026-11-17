#!/usr/bin/env bash
# QA E2E (NAVEGADOR REAL) del SISTEMA DE RECUPERACIÓN DE CUENTA (v6.4).
#
# A diferencia de qa-recuperacion.sh (API + BD), esta suite conduce la interfaz
# de verdad con agent-browser: lo que un usuario hace con clicks y teclado.
#
# Cobertura E2E:
#   E1. Registro por API de los tres usuarios de prueba.
#   E2. «¿Olvidaste tu contraseña?» → mini-form → mensaje genérico visible.
#   E3. /recuperar con token inválido → aviso claro visible.
#   E4. Canje REAL E2E: token sembrado con el hash del producto → formulario de
#       contraseña nueva → «¡Listo!» → LOGIN EN EL NAVEGADOR con la nueva ✓ y
#       la vieja rechazada.
#   E5. Tarjeta de Seguridad: usuario SIN correo → recordatorio ámbar visible
#       → agrega su correo → pide el código → código confirmado → estado verde
#       «Recuperación de cuenta activa».
#   E6. Usuario con opt-out marcado y sin correo → tarjeta NO aparece.
#   E7. Plantilla corporativa: el HTML del correo de reset lleva la cabecera
#       «Atarama Account» y el botón CTA (chequeo de la función renderizada).
#
# Antifragilidad: el texto de una página se PINTA antes de que React enganche
# los handlers (hidratación), así que un click/fill único puede perderse. Toda
# interacción crítica usa retry (click_until / fill_until) con un texto destino
# EXCLUSIVO de la etapa — reintentar es idempotente: si el primer intento ya
# funcionó, el botón desapareció, el find falla en silencio y la espera da OK.
set -u
cd /home/z/my-project

BASE=http://localhost:3000
ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0
QA_PWD='Hr8#KwTz!4Nm$Lq9Vb2&'
NEW_PWD='Nueva!Clave2026x'
STAMP=$(date +%s | tail -c 6)
U1="qae2ea$STAMP"   # usuario del canje E4
U2="qae2eb$STAMP"   # usuario de la tarjeta E5
U3="qae2ec$STAMP"   # usuario opt-out E6
dbn() { node --env-file=.env -e "$1"; }

echo "== 0. Postgres + server standalone + navegador =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true; sleep 2
pkill -f "standalone[/]server.js" 2>/dev/null; pkill -f "next[ ]dev" 2>/dev/null; sleep 2
(set -a; . ./.env; set +a; . scripts/qa-env.sh >/dev/null 2>&1; export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0; setsid nohup bun .next/standalone/server.js > server.log 2>&1 &)
READY=0
for i in $(seq 1 30); do curl -sf --max-time 1 "$BASE/api" >/dev/null 2>&1 && { READY=1; break; }; sleep 1; done
[ "$READY" = 1 ] && ok "server listo" || { bad "server no arranca"; tail -5 server.log; exit 1; }
agent-browser close >/dev/null 2>&1
agent-browser open "$BASE" >/dev/null 2>&1 && ok "navegador abierto" || { bad "no abre navegador"; exit 1; }

# Helper: registrar N por API (los datos, no la UI, para no repetir lo ya
# cubierto por qa-modal); el login SIEMPRE por navegador.
register_api() {
  curl -s -o /dev/null -w '%{http_code}' -X POST "$BASE/api/auth/register" \
    -H 'Content-Type: application/json' \
    -d "{\"username\":\"$1\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}"
}

# click_until NOMBRE_TEXTO_ESPERA: pulsa el botón hasta que el texto destino
# aparezca (máx. 3 intentos). Reintentar es seguro: si el click ya funcionó,
# el botón ya no está y la espera es la que decide.
click_until() {
  local name="$1" waittext="$2"
  for i in 1 2 3; do
    agent-browser find role button click --name "$name" >/dev/null 2>&1
    agent-browser wait --text "$waittext" --timeout 12000 >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

# fill_until LABEL VALOR TEXTO_ESPERA: rellena el campo hasta que el texto
# destino aparezca (el fill es idempotente; el texto confirma el efecto).
fill_until() {
  local label="$1" value="$2" waittext="$3"
  for i in 1 2 3; do
    agent-browser find label "$label" fill "$value" >/dev/null 2>&1
    agent-browser wait --text "$waittext" --timeout 10000 >/dev/null 2>&1 && return 0
    sleep 1
  done
  return 1
}

# Helper de login por navegador (banner → Entrar → credenciales → panel).
ui_login() {
  agent-browser close >/dev/null 2>&1
  agent-browser open "$BASE" >/dev/null 2>&1
  sleep 1
  agent-browser find role button click --name "Aceptar" >/dev/null 2>&1
  agent-browser find role button click --name "Entrar" >/dev/null 2>&1
  agent-browser wait --text "Username" --timeout 20000 >/dev/null 2>&1
  sleep 1
  agent-browser find label "Username" fill "$1" >/dev/null 2>&1
  agent-browser find label "Contraseña" fill "$2" >/dev/null 2>&1
  agent-browser press Enter >/dev/null 2>&1
  agent-browser wait --url "panel" --timeout 20000 >/dev/null 2>&1 || {
    # Reintento único: un Enter perdido (toast del intento anterior, foco) no
    # debe tumbar la sección entera.
    sleep 1
    agent-browser find label "Contraseña" fill "$2" >/dev/null 2>&1
    agent-browser press Enter >/dev/null 2>&1
    agent-browser wait --url "panel" --timeout 20000 >/dev/null 2>&1
  }
}

echo "== E1. usuarios de prueba (API) =="
[ "$(register_api "$U1")" = "201" ] && ok "usuario E4 ($U1) registrado" || { bad "registro E4"; exit 1; }
[ "$(register_api "$U2")" = "201" ] && ok "usuario E5 ($U2) registrado" || { bad "registro E5"; exit 1; }
[ "$(register_api "$U3")" = "201" ] && ok "usuario E6 ($U3) registrado" || { bad "registro E6"; exit 1; }

agent-browser close >/dev/null 2>&1
echo "== E2. ¿Olvidaste tu contraseña? → mensaje genérico visible (SIN sesión: si se"
echo "      hace tras un login, el landing ya no muestra el modal «Entrar») =="
agent-browser open "$BASE" >/dev/null 2>&1
sleep 1
agent-browser find role button click --name "Aceptar" >/dev/null 2>&1
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser wait --text "Username" --timeout 20000 >/dev/null 2>&1
sleep 1
click_until "¿Olvidaste tu contraseña?" "Usuario o correo" && ok "mini-form abierto" || bad "mini-form no abre"
sleep 1
agent-browser find label "Usuario o correo" fill "$U1" >/dev/null 2>&1
click_until "Enviarme el enlace" "vence en 30 minutos" && ok "mensaje genérico visible" || bad "mensaje genérico no aparece"
agent-browser close >/dev/null 2>&1

echo "== E1b. login E2E del primero =="
ui_login "$U1" "$QA_PWD" && ok "login E2E en el navegador ✓" || bad "login E2E no llegó al panel"

echo "== E3. /recuperar con token inválido → aviso claro =="
agent-browser close >/dev/null 2>&1
agent-browser open "$BASE/recuperar?token=qatoken-invalido-00000000000000" >/dev/null 2>&1
agent-browser wait --text "Contraseña nueva" --timeout 20000 >/dev/null 2>&1
sleep 1
agent-browser find label "Contraseña nueva" fill "$NEW_PWD" >/dev/null 2>&1
agent-browser find label "Repite la contraseña" fill "$NEW_PWD" >/dev/null 2>&1
click_until "Guardar contraseña" "no es válido o ya expiró" && ok "token inválido → aviso visible" || bad "aviso de token inválido no aparece"

echo "== E4. canje REAL E2E: token sembrado → contraseña nueva → login en el navegador =="
RAW="qae2e-$(date +%s)-abcdef0123456789"
dbn "const{createHash}=require('crypto');const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:'$U1'}});await p.passwordResetToken.deleteMany({where:{userId:u.id}});await p.passwordResetToken.create({data:{userId:u.id,tokenHash:createHash('sha256').update('$RAW').digest('hex'),expiresAt:new Date(Date.now()+1800000)}});console.log('sembrado')})().catch(e=>{console.error(e.message);process.exit(1)}).finally(()=>p.\$disconnect())" >/dev/null 2>&1
agent-browser close >/dev/null 2>&1
agent-browser open "$BASE/recuperar?token=$RAW" >/dev/null 2>&1
agent-browser wait --text "Contraseña nueva" --timeout 20000 >/dev/null 2>&1
sleep 1
agent-browser find label "Contraseña nueva" fill "$NEW_PWD" >/dev/null 2>&1
agent-browser find label "Repite la contraseña" fill "$NEW_PWD" >/dev/null 2>&1
click_until "Guardar contraseña" "¡Listo!" && ok "canje E2E: confirmación visible" || bad "sin confirmación del canje"
ui_login "$U1" "$NEW_PWD" && ok "login E2E con la contraseña NUEVA ✓" || bad "la nueva contraseña NO entra por navegador"
agent-browser snapshot 2>/dev/null | grep -q "$U1" && ok "sesión real visible en el panel" || true
ui_login "$U1" "$QA_PWD" || true
agent-browser url 2>/dev/null | grep -q "panel" && bad "la VIEJA contraseña aún entra (E2E)" || ok "la VIEJA contraseña ya no entra (E2E)"

echo "== E5. tarjeta de Seguridad: sin correo → recordatorio → agregar → verificar → verde =="
ui_login "$U2" "$QA_PWD" && ok "login E5 ✓" || bad "login E5 no llegó al panel"
agent-browser open "$BASE/panel/user/seguridad" >/dev/null 2>&1
agent-browser wait --text "Cambiar contraseña" --timeout 20000 >/dev/null 2>&1 && ok "Seguridad cargó con sesión" || bad "Seguridad sin sesión (¿cookie perdida?)"
sleep 1
agent-browser wait --text "Agrega tu correo electrónico" --timeout 20000 >/dev/null 2>&1 && ok "recordatorio ámbar visible (sin correo)" || bad "recordatorio no aparece"
EMAIL_U2="qae2e.$STAMP@atarama.test"
# Texto EXCLUSIVO de la etapa de código (el del tile de 2FA —«un código de 6
# dígitos»— está SIEMPRE en la página y daba un falso positivo).
fill_until "Correo electrónico" "$EMAIL_U2" "Tu correo electrónico"
click_until "Agregar y verificar" "Te enviamos un código" && ok "paso de código visible" || bad "no pasó al paso del código"
# El código crudo solo viaja por el correo: la suite siembra el suyo (hash del producto).
dbn "const{createHash}=require('crypto');const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:'$U2'}});await p.emailVerificationToken.deleteMany({where:{userId:u.id}});await p.emailVerificationToken.create({data:{userId:u.id,email:'$EMAIL_U2',codeHash:createHash('sha256').update('654321').digest('hex'),expiresAt:new Date(Date.now()+600000)}});console.log('sembrado')})().catch(e=>{console.error(e.message);process.exit(1)}).finally(()=>p.\$disconnect())" >/dev/null 2>&1
# Por selector con NOMBRE (aria-label): un textbox sin nombre es frágil.
agent-browser find label "Código de verificación" fill "654321" >/dev/null 2>&1
click_until "Confirmar" "Recuperación de cuenta activa" && ok "estado verde: verificación E2E ✓" || bad "no llegó al estado verde"
agent-browser snapshot 2>/dev/null | grep -q "$EMAIL_U2" && ok "el correo verificado se muestra" || bad "el correo verificado no se muestra"

echo "== E6. opt-out marcado y sin correo → tarjeta NO aparece =="
dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();(async()=>{const u=await p.user.findUnique({where:{username:'$U3'}});await p.user.update({where:{id:u.id},data:{email:null,emailOptOut:true,emailOptOutAt:new Date()}});console.log('optout')})().catch(e=>{console.error(e.message);process.exit(1)}).finally(()=>p.\$disconnect())" >/dev/null 2>&1
ui_login "$U3" "$QA_PWD" && ok "login E6 ✓" || bad "login E6 no llegó al panel"
agent-browser open "$BASE/panel/user/seguridad" >/dev/null 2>&1
agent-browser wait --text "Cambiar contraseña" --timeout 20000 >/dev/null 2>&1 && ok "Seguridad E6 cargó con sesión" || bad "Seguridad E6 sin sesión"
sleep 1
agent-browser snapshot 2>/dev/null | grep -q "Agrega tu correo electrónico" && bad "el recordatorio aparece pese al opt-out" || ok "opt-out respetado: sin recordatorio"

echo "== E7. plantilla corporativa en el correo de reset =="
TPL=$(bun -e "import {corporateEmail} from './src/lib/email/templates.ts';const e=corporateEmail({title:'T',intro:'I',cta:{label:'L',href:'https://x/recuperar?token=abc'},note:'N',footer:'F'});console.log(e.html.includes('Atarama')&&e.html.includes('recuperar?token=abc')&&e.html.includes('#047857')&&e.text.includes('abc')?'plantilla-ok':'plantilla-mal')" 2>/dev/null)
[ "$TPL" = "plantilla-ok" ] && ok "plantilla: wordmark + CTA con el token + acento esmeralda + texto plano" || bad "plantilla corporativa no renderiza como se espera ($TPL)"

echo "== limpieza =="
dbn "const{PrismaClient}=require('@prisma/client');const p=new PrismaClient();p.user.deleteMany({where:{OR:[{username:'$U1'},{username:'$U2'},{username:'$U3'}]}}).then(r=>console.log('limpio:'+r.count)).finally(()=>p.\$disconnect())" 2>/dev/null | tail -1
agent-browser close >/dev/null 2>&1
ok "usuarios de prueba eliminados"

echo ""
if [ "$FAILED" = "0" ]; then
  echo "══ RESULTADO: TODO-BIEN ══"
else
  echo "══ RESULTADO: HAY-FALLOS ══"
  exit 1
fi
