#!/usr/bin/env bash
# ---------------------------------------------------------------------------
# Atarama Account — Postgres embebido (binarios reales, sin root)
# start / stop / status
# ---------------------------------------------------------------------------
set -euo pipefail

BIN="node_modules/@embedded-postgres/linux-x64/native/bin"
DATA="db/postgres"
PORT=5433
PGUSER="atarama"
PGPASS="atarama"
DBNAME="atarama"

ctl() { "$BIN/pg_ctl" -D "$DATA" "$@"; }

start() {
  mkdir -p db
  if [ ! -f "$DATA/PG_VERSION" ]; then
    echo "[pg] Inicializando cluster en $DATA ..."
    printf '%s\n' "$PGPASS" > /tmp/.atarama_pg_pw
    "$BIN/initdb" -D "$DATA" -U "$PGUSER" --pwfile=/tmp/.atarama_pg_pw \
      --encoding=UTF8 --no-locale -A password > /dev/null
    rm -f /tmp/.atarama_pg_pw
  fi

  if ctl status > /dev/null 2>&1; then
    echo "[pg] Ya está corriendo."
  else
    echo "[pg] Arrancando en puerto $PORT ..."
    ctl -o "-p $PORT -k /tmp -c listen_addresses=127.0.0.1" -l db/postgres.log -w start > /dev/null
  fi

  node scripts/ensure-database.mjs "$PORT" "$PGUSER" "$PGPASS" "$DBNAME"
  echo "[pg] Listo: postgresql://$PGUSER:***@127.0.0.1:$PORT/$DBNAME"
}

stop()  { ctl -m fast stop 2>/dev/null && echo "[pg] Detenido." || echo "[pg] No estaba corriendo."; }
status() { ctl status && true || echo "[pg] Detenido."; }

case "${1:-start}" in
  start)  start ;;
  stop)   stop ;;
  status) status ;;
  *) echo "Uso: $0 {start|stop|status}"; exit 1 ;;
esac
