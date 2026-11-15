#!/usr/bin/env bash
# Sincroniza el esquema de Prisma ANTES del build SOLO si hay una BD REAL
# alcanzable. Por qué existe (CI v6.1): el build corría `prisma db push`
# incondicionalmente y el CI no tiene postgres — el push moría con P1001 y
# cada push a main se pintaba rojo. Con este guard:
#   · CI (DATABASE_URL ficticia, sin BD)      → OMITE el sync y compila.
#   · Vercel (DATABASE_URL real del proyecto) → sincroniza el esquema, igual
#     que lo venía haciendo el build desde v5.5.
#   · VPS (npm start → prestart)              → sincroniza antes de arrancar.
set -u
cd "$(dirname "$0")/.."

URL="${DATABASE_URL:-}"
if [ -z "$URL" ]; then
  echo "[sync-schema] Sin DATABASE_URL en el entorno: se omite el sync."
  exit 0
fi

# Host y puerto fuera de la URL (postgresql://user:pass@host:port/db?...)
HOSTPORT=$(node -e '
const m = (process.env.DATABASE_URL || "").match(/@([^/:?]+)(?::(\d+))?/);
if (!m) process.exit(1);
console.log(m[1] + " " + (m[2] || 5432));
' 2>/dev/null) || HOSTPORT=""
HOST=${HOSTPORT%% *}
PORT=${HOSTPORT##* }
[ -z "$HOST" ] && { echo "[sync-schema] URL no interpretable: se omite el sync."; exit 0; }

# ¿La BD responde en TCP? (3 s de margen). Si no, es CI/compilación sin BD:
# el sync se omite SIN marcar el build como fallido.
if ! (echo > "/dev/tcp/$HOST/$PORT") >/dev/null 2>&1; then
  echo "[sync-schema] BD no alcanzable en $HOST:$PORT (CI sin postgres): se omite el sync del esquema."
  exit 0
fi

echo "[sync-schema] BD alcanzable en $HOST:$PORT: sincronizando esquema..."
bunx prisma db push --skip-generate
