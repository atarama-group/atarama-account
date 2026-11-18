#!/usr/bin/env bash
# ORQUESTADOR DE AUDITORÍA COMPLETA — autosuficiente: NO exige que el operador
# prepare nada. Él solo: levanta postgres, carga el entorno QA estable,
# construye el build de producción (sincronizando el esquema contra la BD de
# QA), corre las 26 suites E2E una por una y deja el veredicto por suite en
# qa-all-results.txt con un resumen final. Requisito del usuario: el único
# comando de operación del sistema es `npm start`; todo lo demás lo orquesta
# este script (o el agente).
set -u
cd /home/z/my-project
OUT=/home/z/my-project/qa-all-results.txt
LOCK=/tmp/qa-all.lock

# ── Candado: dos baterías en paralelo se pisan el puerto 3000 y se
#    contaminan entre sí (hallazgo v6.1: la batería corrió junto a otro
#    runner y 4 suites fallaron por esa interferencia, no por el producto).
if [ -f "$LOCK" ] && kill -0 "$(cat "$LOCK")" 2>/dev/null; then
  echo "[qa-all] YA HAY una batería corriendo (pid $(cat "$LOCK")). Espera a que termine."
  exit 2
fi
echo $$ > "$LOCK"
trap 'rm -f "$LOCK"' EXIT

: > "$OUT"

# ── 1. Postgres local de QA, con ESPERA ACTIVA de readiness ──────────────────
# Un `|| true` silencioso NO basta: en la batería anterior el sandbox acababa
# de reciclarse, postgres tardó más de lo asumido y las primeras suites
# (smoke-test) vieron «database: down» + register 500. Aquí se espera hasta
# que la BD responda de verdad y se ABORTA con aviso claro si nunca llega.
echo "[qa-all] 1/3: levantando postgres de QA..." | tee -a "$OUT"
bash scripts/postgres.sh start > /dev/null 2>&1 || true
PG_OK=0
for i in $(seq 1 60); do
  if (echo > /dev/tcp/127.0.0.1/5433) >/dev/null 2>&1; then PG_OK=1; break; fi
  sleep 1
done
if [ "$PG_OK" != 1 ]; then
  echo "[qa-all] POSTGRES NO RESPONDIÓ en 60 s: abortando (revisar scripts/postgres.sh)" | tee -a "$OUT"
  exit 1
fi
echo "[qa-all] postgres listo tras ${i}s" | tee -a "$OUT"
sleep 1

# ── 2. Entorno QA estable + build de producción ──────────────────────────────
# Con el entorno QA cargado ANTES del build, sync-schema sincroniza el esquema
# contra la BD de QA (no contra el .env, que el sandbox puede reescribir roto).
echo "[qa-all] 2/3: build de producción con esquema sincronizado..." | tee -a "$OUT"
set -a; . scripts/qa-env.sh; set +a
if ! bun run build > /dev/null 2>&1; then
  echo "[qa-all] BUILD FALLÓ, abortando (revisar bun run build a mano)" | tee -a "$OUT"
  exit 1
fi

# ── 3. Las 25 suites, en orden fijo ──────────────────────────────────────────
echo "[qa-all] 3/3: corriendo las suites..." | tee -a "$OUT"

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
  qa-recuperacion.sh
  qa-e2e-recuperacion.sh
  qa-auditoria-correo.sh
  qa-auditoria-admin.sh
  qa-sesiones.sh
  qa-delete.sh
  qa-2fa.sh
  qa-modal.sh
  qa-admin.sh
  qa-admin-edit.sh
  qa-email.sh
  qa-email-send.sh
  qa-oidc.sh
  qa-notificaciones.sh
  qa-pentest.sh
  prod-e2e.sh
)

TOTAL=0; PASADOS=0; FALLIDAS=""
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
    FALLIDAS="$FALLIDAS $s"
  fi
done

echo >> "$OUT"
echo "══════════ RESUMEN FINAL: $PASADOS/$TOTAL suites en verde ══════════" >> "$OUT"
[ -n "$FALLIDAS" ] && echo "Suites con fallos:$FALLIDAS (detalle completo arriba)" >> "$OUT"
echo "batería completa: $PASADOS/$TOTAL PASS"
if [ -n "$FALLIDAS" ]; then echo "con fallos:$FALLIDAS"; fi
# El exit code refleja las suites caídas (0 = verde). Antes, el `[ -n ]`
# falso de la última línea devolvía 1 incluso con la batería en verde.
exit $(( TOTAL - PASADOS ))
