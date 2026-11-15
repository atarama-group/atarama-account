#!/usr/bin/env bash
# Re-ejecución de las suites que fallaron en la batería, con build de
# producción al inicio y LOG COMPLETO por suite en qa-rerun/ para diagnóstico.
set -u
cd /home/z/my-project
mkdir -p qa-rerun
echo "[rerun] build de producción..."
bun run build > /dev/null 2>&1 || { echo "BUILD FALLÓ"; exit 1; }

for s in qa-historial qa-sesiones qa-delete qa-2fa qa-admin qa-admin-edit qa-email qa-email-send qa-oidc qa-pentest prod-e2e; do
  echo "── $s"
  bash "scripts/$s.sh" > "qa-rerun/$s.log" 2>&1
  V=$(grep -E "^══" "qa-rerun/$s.log" | tail -1)
  echo "   $s → ${V:-SIN VEREDICTO (ver log)}"
done
echo "[rerun] listo"
