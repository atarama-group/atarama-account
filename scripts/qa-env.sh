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

if [ -d .next/standalone ]; then
  # Las DEMÁS variables del .env raíz (p. ej. YAPE_PHONE) se PRESERVAN: si se
  # borraran, cualquier arranque desde .next/standalone tras una suite dejaría
  # la recarga externa apagada (hallazgo v5.5: el usuario puso la variable y la
  # sección seguía sin aparecer). Solo se pisan las dos que QA controla.
  grep -vE '^(DATABASE_URL|AUTH_SECRET)=' .env 2>/dev/null > .next/standalone/.env || true
  printf 'DATABASE_URL=%s\nAUTH_SECRET=%s\n' "$DATABASE_URL" "$AUTH_SECRET" \
    >> .next/standalone/.env
fi
