#!/usr/bin/env bash
# Atarama Account — preparación ÚNICA del VPS para el despliegue automático.
#
# Se ejecuta UNA sola vez en el VPS. Todo lo demás (cada push a main) lo hace
# GitHub Actions solo: compila, envía a /opt/atarama-account/new/ y llama a
# swap.sh, que este script instala.
#
# Requisitos previos (una vez):
#   1. Este repositorio accesible en el VPS (clónalo con la URL que ya usas).
#   2. /opt/atarama-account/.env con el .env REAL de producción
#      (DATABASE_URL de Neon + AUTH_SECRET + el resto de variables).
#      RENDIMIENTO con Neon: usa el endpoint POOLED (-pooler) en el host del
#      DATABASE_URL — cada consulta paga un RTT de red y el sin-pool además
#      puede pagar reconexiones; y ojo: Neon SUSPENDE la BD tras minutos sin
#      uso — el primer login tras la pausa paga el despertar (1-3s extra).
#   3. Node.js 20+ y npm (el script avisa si faltan).
#
# Uso:  sudo bash scripts/vps-setup.sh
set -euo pipefail

BASE=/opt/atarama-account
PORT="${PORT:-3000}"

[ "$(id -u)" = 0 ] || { echo "Ejecuta con sudo."; exit 1; }
[ -f "$BASE/.env" ] || { echo "Falta $BASE/.env (DATABASE_URL + AUTH_SECRET reales). Créalo primero."; exit 1; }

# Node 20+ es requisito de Next 16.
if ! command -v node >/dev/null || [ "$(node -p 'parseInt(process.versions.node)')" -lt 20 ]; then
  echo "Node 20+ no encontrado: instala NodeSource 22 (curl -fsSL https://deb.nodesource.com/setup_22.x | sudo bash - && sudo apt-get install -y nodejs) y vuelve a correr este script."
  exit 1
fi

mkdir -p "$BASE/new" "$BASE/current" "$BASE/old"

# ── swap.sh: el corazón del deploy atómico ──────────────────────────────────
cat > "$BASE/swap.sh" <<'SWAP'
#!/usr/bin/env bash
# Convierte new/ en current/ de forma segura. Llamado por GitHub Actions.
set -euo pipefail
BASE=/opt/atarama-account
cd "$BASE"
[ -d new/server.js ] || [ -f new/server.js ] || { echo "new/ no trae build"; exit 1; }

set -a; . "$BASE/.env"; set +a   # el push del schema necesita el DATABASE_URL real

# 1. Migrar el esquema ANTES de mover el build (idempotente: si no hay cambios, no-op).
if ! npm exec --yes prisma@6.19.3 -- db push --skip-generate --schema="$BASE/new/schema.prisma"; then
  echo "FALLO el push del schema: se aborta sin tocar el servicio."; exit 1
fi

# 2. Swap atómico con respaldo del release anterior.
rm -rf old
if [ -d current ]; then mv current old; fi
mv new current

# 3. Reiniciar y health-check contra /api/health (exige db up).
systemctl restart atarama-account
for i in $(seq 1 15); do
  sleep 2
  if curl -fsS "http://127.0.0.1:${PORT:-3000}/api/health" 2>/dev/null | grep -q '"db":"up"'; then
    echo "DEPLOY OK — salud verificada tras $((i*2))s"; exit 0
  fi
done

# 4. Rollback: la versión anterior vuelve a current y se reinicia.
echo "Health check falló: ROLLBACK al release anterior."
rm -rf new
if [ -d old ]; then mv old current; systemctl restart atarama-account; fi
exit 1
SWAP
chmod +x "$BASE/swap.sh"

# ── Servicio systemd: proceso persistente (rate-limit y purga viven aquí) ──
cat > /etc/systemd/system/atarama-account.service <<UNIT
[Unit]
Description=Atarama Account (standalone Next)
After=network.target

[Service]
Type=simple
WorkingDirectory=$BASE/current
EnvironmentFile=$BASE/.env
Environment=NODE_ENV=production
Environment=PORT=$PORT
Environment=HOSTNAME=0.0.0.0
ExecStart=/usr/bin/env node $BASE/current/server.js
Restart=always
RestartSec=3

[Install]
WantedBy=multi-user.target
UNIT

systemctl daemon-reload
systemctl enable atarama-account

# Primer arranque solo si el servicio aún no corre con un build previo.
systemctl is-active --quiet atarama-account || {
  [ -f "$BASE/current/server.js" ] && systemctl start atarama-account || \
    echo "Sin build todavía: el primer push a main lo enviará y arrancará solo."
}

echo "VPS listo. Cada push a main compila, envía y reinicia solo."
