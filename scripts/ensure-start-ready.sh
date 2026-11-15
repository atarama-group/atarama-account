#!/usr/bin/env bash
# Garantiza que `npm start` arranque SIEMPRE, sin que el operador corra nada
# más (requisito del VPS: el único comando es npm start):
#   · Si NO existe el build de producción (.next/standalone/server.js) — p.
#     ej. un clone fresco o tras un git pull que cambió código — lo construye
#     (bun run build ya sincroniza el esquema contra la BD real si alcanzable).
#   · Si el build YA existe, solo sincroniza el esquema (por si el git pull
#     trajo cambios de prisma/schema.prisma) y arranca con lo que hay.
set -u
cd "$(dirname "$0")/.."

if [ ! -f .next/standalone/server.js ]; then
  echo "[prestart] No hay build de producción: construyendo (tarda ~1 min)..."
  bun run build
else
  # El standalone copia el .env raíz al construirse; si el operador editó el
  # .env después del build, el fichero del standalone GANARÍA al arrancar
  # (hallazgo v5.5). Se refresca para que el .env actual manda.
  if [ -f .env ]; then
    grep -vE '^(DATABASE_URL|AUTH_SECRET)=' .env > .next/standalone/.env 2>/dev/null || true
    grep -E '^(DATABASE_URL|AUTH_SECRET)=' .env >> .next/standalone/.env 2>/dev/null || true
  fi
  bash scripts/sync-schema.sh
fi
