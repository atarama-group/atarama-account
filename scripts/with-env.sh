#!/usr/bin/env bash
# Atarama Account — ejecuta un comando con las variables de .env cargadas.
# Necesario porque el sandbox hereda DATABASE_URL y Prisma CLI daría prioridad a ella.
set -euo pipefail
set -a
. ./.env
set +a
exec "$@"
