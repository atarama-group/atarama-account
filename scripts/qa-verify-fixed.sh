#!/usr/bin/env bash
# Verificación de las 3 suites reparadas por la auditoría.
set -u
cd /home/z/my-project
mkdir -p qa-rerun
echo "[verif] build..."
bun run build > /dev/null 2>&1 || { echo "BUILD FALLÓ"; exit 1; }
for s in qa-admin qa-admin-edit qa-sesiones; do
  echo "── $s"
  bash "scripts/$s.sh" > "qa-rerun/$s-v2.log" 2>&1
  V=$(grep -E "RESULTADO" "qa-rerun/$s-v2.log" | tail -1)
  echo "   $s → ${V:-SIN VEREDICTO}"
done
echo "[verif] listo"
