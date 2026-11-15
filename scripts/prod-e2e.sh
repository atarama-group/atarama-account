#!/usr/bin/env bash
# E2E en PRODUCCIÓN local: postgres + servidor standalone + navegador real.
# Todo en UNA llamada: el sandbox mata procesos entre llamadas de Bash.
# Verifica el bug reportado: el botón "Entrar" debe aparecer (hidratación con
# CSP-nonce en una página force-dynamic) y el login debe llevar al panel.
set -u
cd /home/z/my-project

ok()  { echo "OK  - $1"; }
bad() { echo "FAIL- $1"; FAILED=1; }
FAILED=0

QA_PWD='Vq7#TzWm!9Rd$Lp2Xk4&'
QA_USER="qaprod$(date +%s | tail -c 5)"
mkdir -p qa-shots

echo "== 1. PostgreSQL =="
bash scripts/postgres.sh start >/dev/null 2>&1 || true
sleep 2
if pgrep -f postgres >/dev/null; then ok "postgres vivo"; else bad "postgres muerto"; fi

echo "== 2. Servidor standalone (NODE_ENV=production, puerto 3000) =="
pkill -f "standalone/server.js" 2>/dev/null; sleep 1
set -a; . ./.env; set +a
export NODE_ENV=production PORT=3000 HOSTNAME=0.0.0.0
setsid nohup bun .next/standalone/server.js > server.log 2>&1 &
echo "   (pid $!)"
READY=0
for i in $(seq 1 30); do
  if curl -sf http://localhost:3000/api >/dev/null 2>&1; then READY=1; break; fi
  sleep 1
done
if [ "$READY" = "1" ]; then ok "server listo tras ${i}s"; else bad "server no responde"; tail -30 server.log; exit 1; fi

echo "== 3. Cabeceras de / =="
curl -sI http://localhost:3000/ | grep -iE "^(content-security|x-frame)" | cut -c1-160

echo "== 4. Registro de usuario QA por API ($QA_USER) =="
HTTP=$(curl -s -o /tmp/reg.json -w '%{http_code}' -X POST http://localhost:3000/api/auth/register \
  -H 'Content-Type: application/json' \
  -d "{\"username\":\"$QA_USER\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}")
echo "   HTTP $HTTP: $(cat /tmp/reg.json)"
if [ "$HTTP" = "201" ]; then ok "registro 201"; else bad "registro HTTP $HTTP"; fi
SETC=$(curl -si -X POST http://localhost:3000/api/auth/login -H 'Content-Type: application/json' \
  -d "{\"username\":\"$QA_USER\",\"password\":\"$QA_PWD\",\"acepta_terminos\":true}" | grep -i "^set-cookie" | cut -d= -f1)
echo "   cookie de sesión: $SETC"
echo "$SETC" | grep -q "__Host-" && ok "cookie __Host- en producción" || bad "cookie sin prefijo __Host-"

echo "== 5. Navegador real: el botón Entrar aparece (hidratación) =="
# Sin limpiar cookies, una sesión de una suite anterior deja al visitante
# logueado: la landing muestra «Ir al panel» y el botón Entrar nunca aparece
# (hallazgo de la auditoría v6.1). Un visitante NUEVO no trae cookies.
agent-browser cookies clear >/dev/null 2>&1
agent-browser open http://localhost:3000 >/dev/null 2>&1
sleep 2
if agent-browser wait --text "Entrar" --timeout 15000 >/dev/null 2>&1; then
  ok "botón ENTRAR visible tras hidratar (el bug reportado está muerto)"
else
  bad "botón Entrar NUNCA apareció: $(agent-browser get url 2>/dev/null)"
fi
agent-browser screenshot qa-shots/prod-01-landing.png >/dev/null 2>&1

echo "== 6. Login completo hasta /panel =="
agent-browser find role button click --name "Entrar" >/dev/null 2>&1
agent-browser find label "Username" fill "$QA_USER" >/dev/null 2>&1
agent-browser find label "Contraseña" fill "$QA_PWD" >/dev/null 2>&1
agent-browser press Enter >/dev/null 2>&1
if agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1; then
  ok "login OK → $(agent-browser get url)"
else
  bad "no llegó al panel: $(agent-browser get url 2>/dev/null)"
fi
agent-browser screenshot qa-shots/prod-02-panel.png >/dev/null 2>&1

echo "== 7. Página 404 (informativo) =="
curl -s http://localhost:3000/pagina-inexistente | grep -oc "could not be found" | head -1

echo "== RESULTADO: $([ $FAILED = 0 ] && echo TODO-BIEN || echo HAY-FALLOS) =="
exit $FAILED
