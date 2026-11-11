#!/usr/bin/env bash
# Atarama Account — garantiza un .env local válido para el Postgres embebido.
#
# Por qué existe: en entornos desechables (sandbox, contenedores de CI) el
# archivo .env puede reescribirse o desaparecer entre ejecuciones, y el server
# arrancaría contra una URL `file:` que Prisma (provider postgresql) rechaza.
# Este script es IDEMPOTENTE y conservador:
#   - Si DATABASE_URL ya apunta a un Postgres real (Neon, Supabase, local...),
#     NO lo toca: respeta lo que el usuario configuró.
#   - Si no apunta a Postgres (o no hay .env), escribe el Postgres embebido
#     local (127.0.0.1:5433, el que gestiona scripts/postgres.sh).
#   - Si falta AUTH_SECRET, genera uno y lo guarda en db/.auth-secret para
#     que sea estable entre reinicios (las sesiones JWT no se invalidan).
set -euo pipefail
cd "$(dirname "$0")/.."

mkdir -p db

# AUTH_SECRET estable (db/ está en .gitignore).
if [ ! -s db/.auth-secret ]; then
  openssl rand -hex 32 > db/.auth-secret
fi

touch .env

# DATABASE_URL: solo reescribir si NO es una cadena de Postgres real.
if ! grep -Eq '^DATABASE_URL=postgresql://' .env; then
  printf 'DATABASE_URL=postgresql://atarama:atarama@localhost:5433/atarama\n' > .env
fi

# AUTH_SECRET: añadir solo si falta.
if ! grep -Eq '^AUTH_SECRET=' .env; then
  printf 'AUTH_SECRET=%s\n' "$(cat db/.auth-secret)" >> .env
fi
