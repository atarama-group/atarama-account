#!/usr/bin/env bash
# BATERÍA COMPLETA DE AUDITORÍA — corre TODAS las suites de QA del sistema,
# una por una (cada una arranta su servidor y limpia sus datos), y deja el
# veredicto por suite en /home/z/my-project/qa-all-results.txt
set -u
cd /home/z/my-project
OUT=/home/z/my-project/qa-all-results.txt
: > "$OUT"

# Estado inicial garantizado: las suites que corren en modo dev (qa-2fa,
# qa-sesiones) borran .next; con el build de producción en pie al comenzar,
# ninguna suite de la batería encuentra «server no arranca» por partida sola.
echo "[qa-all] construyendo .next de producción..." >> "$OUT"
bun run build > /dev/null 2>&1 || { echo "[qa-all] BUILD FALLÓ, abortando" >> "$OUT"; exit 1; }

SUITES=(
  smoke-test.sh
  qa-support.sh
  qa-reclamaciones.sh
  qa-legal-adjuntos.sh
  qa-privacy.sh
  qa-deposits.sh
  qa-credits.sh
  qa-payments.sh
  qa-profile.sh
  qa-historial.sh
  qa-sesiones.sh
  qa-delete.sh
  qa-2fa.sh
  qa-modal.sh
  qa-admin.sh
  qa-admin-edit.sh
  qa-email.sh
  qa-email-send.sh
  qa-oidc.sh
  qa-pentest.sh
  prod-e2e.sh
)

TOTAL=0; PASADOS=0
for s in "${SUITES[@]}"; do
  TOTAL=$((TOTAL+1))
  echo "──────────────────────────────────────────────" >> "$OUT"
  echo "SUITE: $s" >> "$OUT"
  echo "──────────────────────────────────────────────" >> "$OUT"
  if bash "scripts/$s" >> "$OUT" 2>&1; then
    echo "== VEREDICTO $s: PASS" >> "$OUT"
    PASADOS=$((PASADOS+1))
  else
    echo "== VEREDICTO $s: FAIL" >> "$OUT"
  fi
done

echo >> "$OUT"
echo "══════════ RESUMEN FINAL: $PASADOS/$TOTAL suites en verde ══════════" >> "$OUT"
echo "batería completa: $PASADOS/$TOTAL PASS"
