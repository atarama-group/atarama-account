#!/usr/bin/env bash
# QA — entorno ESTABLE para las suites E2E (fuente con:  . scripts/qa-env.sh).
#
# Por qué existe: el sandbox puede reescribir el .env del proyecto en
# cualquier momento con una DATABASE_URL inválida para esta app (file:, que
# es de SQLite) y SIN AUTH_SECRET. Las suites no dependen de él:
#   · DATABASE_URL → la BD embebida de scripts/postgres.sh (127.0.0.1:5433).
#   · AUTH_SECRET  → db/.qa-auth-secret (estable entre ejecuciones: las
#     configuraciones cifradas de una suite siguen legibles en la siguiente).
#     db/ está en .gitignore: el secreto jamás sale del sandbox.
# Además repara .next/standalone/.env: `next build` copia el .env raíz al
# standalone y ESE fichero gana al env del proceso al arrancar server.js — si
# el build se hizo con el .env roto del entorno, el server conectaría mal
# aunque el proceso lleve las variables correctas.

export DATABASE_URL="postgresql://atarama:atarama@127.0.0.1:5433/atarama"

if [ -f db/.qa-auth-secret ]; then
  AUTH_SECRET="$(cat db/.qa-auth-secret)"
else
  AUTH_SECRET="$(node -e 'console.log(require("crypto").randomBytes(48).toString("base64url"))')"
  mkdir -p db
  printf '%s' "$AUTH_SECRET" > db/.qa-auth-secret
fi
export AUTH_SECRET

# ── Repara TAMBIÉN el .env RAÍZ ──────────────────────────────────────────────
# Hallazgo v6.2: el sandbox reescribe el .env raíz en CUALQUIER momento con
# DATABASE_URL=file: (SQLite, inválida para esta app) y SIN AUTH_SECRET. Las
# suites que lo fuentean directamente (smoke-test, qa-historial, qa-modal...)
# arrancaban un server con la BD rota → register 500 / «database: down»
# intermitentes según el momento de la reescritura. Con esto, cualquier suite
# que importe qa-env deja el .env raíz sano además de exportar las variables.
if [ -f .env ] && { grep -q '^DATABASE_URL=file:' .env || ! grep -q '^AUTH_SECRET=' .env; }; then
  QA_URL_REPAIR="$DATABASE_URL" QA_SECRET_REPAIR="$AUTH_SECRET" node -e '
const fs = require("fs");
const lines = fs.readFileSync(".env", "utf8").split("\n").filter(l => l.trim() !== "");
const put = (key, val) => {
  const i = lines.findIndex(l => l.startsWith(key + "="));
  if (i >= 0) lines[i] = key + "=" + val; else lines.push(key + "=" + val);
};
put("DATABASE_URL", process.env.QA_URL_REPAIR);
put("AUTH_SECRET", process.env.QA_SECRET_REPAIR);
fs.writeFileSync(".env", lines.join("\n") + "\n");
console.log("[qa-env] .env raíz reparado (DATABASE_URL + AUTH_SECRET restaurados)");
'
fi

if [ -d .next/standalone ]; then
  # Las DEMÁS variables del .env raíz (p. ej. YAPE_PHONE) se PRESERVAN: si se
  # borraran, cualquier arranque desde .next/standalone tras una suite dejaría
  # la recarga externa apagada (hallazgo v5.5: el usuario puso la variable y la
  # sección seguía sin aparecer). Solo se pisan las dos que QA controla.
  grep -vE '^(DATABASE_URL|AUTH_SECRET)=' .env 2>/dev/null > .next/standalone/.env || true
  printf 'DATABASE_URL=%s\nAUTH_SECRET=%s\n' "$DATABASE_URL" "$AUTH_SECRET" \
    >> .next/standalone/.env
fi

# ── ui_login: login por navegador CON REINTENTOS ─────────────────────────────
# La pestaña headless (agent-browser) a veces arranca wedged (about:blank) o
# el Enter cae antes de que el modal esté listo: la suite falla entera por un
# síntoma de infraestructura, no de producto (hallazgo de la auditoría v6.1:
# qa-2fa ya lo resolvía con reintentos y las demás suites no). 3 intentos con
# navegación fresca. Uso: ui_login "$USERNAME" "$PASSWORD" && ok ... || bad ...
ui_login() {
  local U="$1" P="$2" i
  local B="${BASE:-http://localhost:3000}"
  agent-browser cookies clear >/dev/null 2>&1
  for i in 1 2 3; do
    agent-browser close >/dev/null 2>&1   # reinicia el demonio: open solo no recupera pestañas wedged
    agent-browser open "$B" >/dev/null 2>&1
    agent-browser find role button click --name "Aceptar" >/dev/null 2>&1 || true   # el banner de cookies reaparece tras cookies clear: hay que aceptarlo ANTES de Entrar
    agent-browser find role button click --name "Entrar" >/dev/null 2>&1
    agent-browser wait --text "Username" --timeout 30000 >/dev/null 2>&1   # el modal debe estar abierto E HIDRATADO antes de llenar (en dev, React tarda)
    agent-browser find label "Username" fill "$U" >/dev/null 2>&1
    agent-browser find label "Contraseña" fill "$P" >/dev/null 2>&1
    agent-browser press Enter >/dev/null 2>&1
    agent-browser wait --url "panel" --timeout 15000 >/dev/null 2>&1 && return 0
    sleep 2
  done
  return 1
}
