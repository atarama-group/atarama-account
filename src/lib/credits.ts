// Atarama Account — créditos: la MONEDA interna del grupo, en céntimos de sol.
//
// Por qué céntimos enteros: 19.99×100 = 1998.9999999999998 en coma flotante
// (hallazgo H1 de la auditoría v3) — el saldo y cada movimiento viven como Int
// y las divisas solo aparecen en la frontera (MP devuelve soles con decimales;
// se redondean a céntimos con la misma tolerancia de 1e-6).
//
// Modelo de confianza de la recarga: el webhook de MercadoPago NO se autentica
// (MP no firma con credenciales que podamos verificar aquí), así que su cuerpo
// JAMÁS se cree: solo se usa para enterarse de que algo pasó y se RE-CONSULTA
// la API de MP con el token del proveedor activo. Si MP dice "approved" y la
// external_reference corresponde a una recarga pendiente, se abona el NETO
// (transaction_details.net_received_amount — lo que MP deposita tras su
// comisión, en soles). La confirmación es idempotente: el UPDATE lleva el
// guard de estado en la propia fila, así que un webhook y un clic en
// «Verificar» corriendo a la vez solo abonan una vez.
//
// El gasto de las apps es ATÓMICO a nivel de BD: updateMany condicional
// (balanceCents >= importe). Dos gastos concurrentes no pueden ambos pasar el
// chequeo de fondos, y un reintento con la misma external_reference devuelve
// el resultado original en vez de cobrar dos veces.
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { activeProvider, createPaymentLink } from '@/lib/payments/payments';

export const RECHARGE_MIN_CENTS = 100; // S/ 1.00
export const RECHARGE_MAX_CENTS = 500_000; // S/ 5 000.00
export const SPEND_MAX_CENTS = 500_000; // techo por operación
export const RECHARGE_APP = 'Recarga de créditos';
export const RECHARGE_CURRENCY = 'PEN';

/** Soles → céntimos SIN la trampa de coma flotante (misma regla que el módulo
 *  de pagos: tolerancia de 1e-6 sobre el redondeo; cualquier tercero decimal
 *  cae fuera). Devuelve null si no son "dinero limpio". */
export function toCents(amount: number): number | null {
  const cents = Math.round(amount * 100);
  if (Math.abs(cents - amount * 100) > 1e-6) return null;
  return cents;
}

/** Céntimos → soles (para las respuestas y los claims OIDC). */
export function fromCents(cents: number): number {
  return Math.round(cents) / 100;
}

/** Saldo actual en céntimos (0 si el usuario nunca recargó). */
export async function getBalanceCents(userId: string): Promise<number> {
  const acc = await db.creditAccount.findUnique({
    where: { userId },
    select: { balanceCents: true },
  });
  return acc?.balanceCents ?? 0;
}

/** Referencia externa COMPUESTA (la misma regla que buildExternalReference del
 *  módulo de pagos): "Recarga de créditos:rec-xxxx". Es la que MP devuelve en
 *  el pago y la que se guarda en la fila para buscarla después. */
function composeReference(own: string): string {
  const app = RECHARGE_APP.replace(/[\r\n]+/g, ' ').trim().slice(0, 40);
  const ref = own.replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
  return `${app}:${ref}`;
}

/** La misma composición, expuesta para el simulador de QA (que crea recargas
 *  pendientes sin pasar por el enlace de MercadoPago). */
export function composeReferenceForQA(own: string): string {
  return composeReference(own);
}

export type RechargeIntentResult =
  | { ok: true; transactionId: string; url: string; reference: string }
  | { ok: false; error: string };

/** Crea la INTENCIÓN de recarga (fila pending) y el enlace de MercadoPago en
 *  soles. Si MP falla, la fila queda 'failed' y el error sube truncado y sin
 *  secretos (igual que en el módulo de pagos). Jamás lanza. */
export async function createRechargeIntent(
  userId: string,
  requestedCents: number,
): Promise<RechargeIntentResult> {
  const ownRef = `rec-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const reference = composeReference(ownRef);
  const tx = await db.creditTransaction.create({
    data: {
      userId,
      type: 'recharge',
      status: 'pending',
      amountCents: 0, // el NETO real lo escribe la confirmación
      requestedCents,
      sourceApp: RECHARGE_APP,
      externalReference: reference,
      detail: `Solicitud de recarga por S/ ${(requestedCents / 100).toFixed(2)}`,
    },
  });

  const link = await createPaymentLink({
    amount: requestedCents / 100,
    currency: RECHARGE_CURRENCY,
    description: `Recarga de créditos Atarama (${(requestedCents / 100).toFixed(2)} PEN)`,
    externalReference: ownRef,
    sourceApp: RECHARGE_APP,
  });

  if (!link.ok) {
    await db.creditTransaction.update({
      where: { id: tx.id },
      data: { status: 'failed', detail: `${tx.detail} — enlace no creado: ${link.error}` },
    });
    return { ok: false, error: link.error };
  }
  return { ok: true, transactionId: tx.id, url: link.url, reference };
}

export type ConfirmResult =
  | { ok: true; creditedCents: number; balanceCents: number; already: boolean }
  | { ok: false; error: string };

/** Confirma una recarga con el NETO que dijo MercadoPago. Idempotente: el
 *  updateMany solo gana para la fila que SIGUE pendiente — el perdedor de la
 *  carrera (webhook vs «Verificar») no abona nada y devuelve already. */
export async function confirmRecharge(
  transactionId: string,
  mpPaymentId: string,
  netCents: number,
): Promise<ConfirmResult> {
  if (!Number.isInteger(netCents) || netCents <= 0) {
    return { ok: false, error: 'El neto informado por el proveedor no es un importe válido.' };
  }
  let won = 0;
  try {
    const updated = await db.creditTransaction.updateMany({
      where: { id: transactionId, type: 'recharge', status: 'pending' },
      data: { status: 'confirmed', amountCents: netCents, mpPaymentId, confirmedAt: new Date() },
    });
    won = updated.count;
  } catch {
    // mpPaymentId duplicado (pago ya contabilizado en otra fila): no abona.
    return { ok: false, error: 'El pago ya había sido contabilizado.' };
  }
  if (won === 0) {
    const tx = await db.creditTransaction.findUnique({
      where: { id: transactionId },
      select: { status: true, amountCents: true, userId: true },
    });
    if (tx?.status === 'confirmed') {
      const balanceCents = await getBalanceCents(tx.userId);
      return { ok: true, creditedCents: tx.amountCents, balanceCents, already: true };
    }
    return { ok: false, error: 'La recarga ya no está pendiente.' };
  }
  const tx = await db.creditTransaction.findUnique({
    where: { id: transactionId },
    select: { userId: true },
  });
  if (!tx) return { ok: false, error: 'La recarga ya no existe.' };
  const acc = await db.creditAccount.upsert({
    where: { userId: tx.userId },
    create: { userId: tx.userId, balanceCents: netCents },
    update: { balanceCents: { increment: netCents } },
  });
  return { ok: true, creditedCents: netCents, balanceCents: acc.balanceCents, already: false };
}

interface MpPaymentLike {
  id?: number | string;
  status?: string;
  external_reference?: string;
  transaction_details?: { net_received_amount?: number };
}

const MP_TIMEOUT_MS = 15_000;

/** Consulta la API de MercadoPago con el token del proveedor activo. Devuelve
 *  null si no hay proveedor, el token no sirve o MP no responde: el que llama
 *  decide (la recarga sigue pendiente, nunca se inventa un abono). */
async function mpGet(path: string): Promise<MpPaymentLike[] | null> {
  const provider = await activeProvider();
  if (!provider || !provider.values.accessToken) return null;
  try {
    const res = await fetch(`https://api.mercadopago.com${path}`, {
      headers: { Authorization: `Bearer ${String(provider.values.accessToken)}` },
      signal: AbortSignal.timeout(MP_TIMEOUT_MS),
    });
    if (!res.ok) return null;
    const data = (await res.json().catch(() => null)) as
      | { results?: MpPaymentLike[] }
      | MpPaymentLike
      | null;
    if (data && Array.isArray((data as { results?: MpPaymentLike[] }).results)) {
      return (data as { results: MpPaymentLike[] }).results;
    }
    if (data && typeof data === 'object') return [data as MpPaymentLike];
    return null;
  } catch {
    return null;
  }
}

/** Neto en céntimos de un pago de MP, o null si el pago no trae un importe
 *  utilizable (0 o decimales sucios). */
function netCentsOf(p: MpPaymentLike): number | null {
  const net = p.transaction_details?.net_received_amount;
  if (typeof net !== 'number' || !Number.isFinite(net)) return null;
  const cents = toCents(net);
  return cents !== null && cents > 0 ? cents : null;
}

export type VerifyResult =
  | { ok: true; status: 'confirmed'; creditedCents: number; balanceCents: number; already: boolean }
  | { ok: true; status: 'still_pending'; balanceCents: number }
  | { ok: true; status: 'rejected'; balanceCents: number }
  | { ok: false; error: string };

/** Verifica una recarga pendiente CONTRA MercadoPago (usa el webhook o el
 *  botón «Verificar ahora» del panel). Busca por external_reference; si MP
 *  dice approved → confirma con el neto; rejected/cancelled → marca la fila
 *  failed; si no hay nada o MP no responde → sigue pendiente. */
export async function verifyRecharge(transaction: {
  id: string;
  externalReference: string | null;
  userId: string;
}): Promise<VerifyResult> {
  if (!transaction.externalReference) {
    return { ok: false, error: 'La recarga no tiene referencia de MercadoPago.' };
  }
  const results = await mpGet(
    `/v1/payments/search?sort=date_added&criteria=desc&external_reference=${encodeURIComponent(transaction.externalReference)}`,
  );
  const balanceCents = await getBalanceCents(transaction.userId);
  if (!results) {
    return {
      ok: true,
      status: 'still_pending',
      balanceCents,
    };
  }
  const mine = results.filter((p) => p.external_reference === transaction.externalReference);
  const approved = mine.find((p) => p.status === 'approved');
  if (approved) {
    const net = netCentsOf(approved);
    if (net === null) {
      return { ok: false, error: 'MercadoPago no informó un neto utilizable para este pago.' };
    }
    const paymentId = String(approved.id ?? '');
    if (!paymentId) return { ok: false, error: 'MercadoPago no informó el id del pago.' };
    const confirmed = await confirmRecharge(transaction.id, paymentId, net);
    if (!confirmed.ok) return { ok: false, error: confirmed.error };
    return {
      ok: true,
      status: 'confirmed',
      creditedCents: confirmed.creditedCents,
      balanceCents: confirmed.balanceCents,
      already: confirmed.already,
    };
  }
  const dead = mine.find(
    (p) =>
      p.status === 'rejected' ||
      p.status === 'cancelled' ||
      // refunded/charged_back ANTES de nuestra confirmación: el dinero volvió
      // sin que se acreditaran créditos — la recarga muere sin abono.
      p.status === 'refunded' ||
      p.status === 'charged_back',
  );
  if (dead) {
    await db.creditTransaction.updateMany({
      where: { id: transaction.id, status: 'pending' },
      data: { status: 'failed', detail: `Pago ${dead.status} en MercadoPago` },
    });
    return { ok: true, status: 'rejected', balanceCents };
  }
  return { ok: true, status: 'still_pending', balanceCents };
}

/** Igual que verifyRecharge pero para el WEBHOOK: MP avisa de un payment id y
 *  se re-consulta ESE pago (el cuerpo del webhook no se cree). */
export async function verifyRechargeByPaymentId(paymentId: string): Promise<VerifyResult> {
  const results = await mpGet(`/v1/payments/${encodeURIComponent(paymentId)}`);
  if (!results || results.length === 0) {
    return { ok: false, error: 'MercadoPago no respondió para ese pago.' };
  }
  const payment = results[0];
  const ref = payment.external_reference ?? '';
  if (!ref) return { ok: false, error: 'El pago no lleva external_reference.' };
  const tx = await db.creditTransaction.findUnique({
    where: { externalReference: ref },
    select: { id: true, externalReference: true, userId: true, status: true, type: true },
  });
  if (!tx || tx.type !== 'recharge') {
    // No es una recarga de créditos (p. ej. un cobro de una app): nada que hacer.
    return { ok: false, error: 'El pago no corresponde a una recarga de créditos.' };
  }
  if (tx.status === 'pending' && (payment.status === 'approved' || payment.status === 'rejected' || payment.status === 'cancelled')) {
    const result = await verifyRecharge({ id: tx.id, externalReference: tx.externalReference, userId: tx.userId });
    // v6.6 — cobertura de auditoría: el camino PRODUCCIÓN del abono (el
    // webhook) dejaba la recarga confirmada SIN evento de historial — solo las
    // rutas de QA y el botón «Verificar ahora» registraban. Se registra aquí,
    // SOLO cuando esta llamada ganó la carrera (already=false): el perdedor
    // (o el botón manual) no duplica el evento.
    if (result.ok && result.status === 'confirmed' && !result.already) {
      await logActivity({
        userId: tx.userId,
        type: 'credit_recharge',
        detail: `Recarga acreditada automáticamente por MercadoPago (pago ${paymentId}): + S/ ${(result.creditedCents / 100).toFixed(2)}`,
      });
      // Notificación de dinero (v6.9): el abono AUTOMÁTICO también avisa por
      // correo — el webhook es el camino PRODUCCIÓN normal y sin esto el
      // usuario no se enteraría hasta abrir el panel. Respeta notifyMoney y
      // el opt-out; el botón «Verificar ahora» comparte el dedup de 10 min.
      void notify({
        userId: tx.userId,
        kind: 'recharge_confirmed',
        detail: `S/ ${(result.creditedCents / 100).toFixed(2)} acreditados a tu saldo`,
      });
    }
    return result;
  }
  if (tx.status === 'confirmed') {
    // Política de NO-REEMBOLSO: si el DINERO volvió (refund o contracargo),
    // los créditos que esa recarga acreditó se revierten automáticamente.
    // Antes de v5 esta rama respondía «ya confirmada» sin mirar el estado
    // vivo: un pago reembasado habría dejado los créditos para siempre (R1).
    if (payment.status === 'refunded' || payment.status === 'charged_back') {
      const claw = await clawbackRecharge(String(payment.id ?? ''), payment.status);
      // Notificación de dinero (v6.9): la REVERSIÓN automática se avisa por
      // correo — el saldo puede quedar negativo y el usuario debe enterarse
      // de por qué. Solo cuando esta reversión fue la que aplicó el cambio
      // (clawed_back): los ecos del mismo webhook no reenvían.
      if (claw.ok && claw.action === 'clawed_back') {
        void notify({
          userId: tx.userId,
          kind: 'credit_refund',
          detail:
            payment.status === 'refunded'
              ? 'el pago fue REEMBOLSADO en MercadoPago y los créditos se revirtieron'
              : 'el pago sufrió un CONTRACARGO en MercadoPago y los créditos se revirtieron',
        });
      }
      return {
        ok: true,
        status: 'confirmed',
        creditedCents: 0,
        balanceCents: claw.balanceCents,
        already: true,
      };
    }
    return {
      ok: true,
      status: 'confirmed',
      creditedCents: 0,
      balanceCents: await getBalanceCents(tx.userId),
      already: true,
    };
  }
  return { ok: true, status: 'still_pending', balanceCents: await getBalanceCents(tx.userId) };
}

// ── Política de NO-REEMBOLSO (auditoría v5) ─────────────────────────────────
// Nadie puede impedir que el DINERO vuelva: el comprador abre una disputa en
// MercadoPago, el banco hace un contracargo o el propio dueño de la cuenta MP
// devuelve un pago desde su panel. Lo que el sistema SÍ puede garantizar es
// que un reembolso jamás deje créditos en circulación: cuando MP informa
// refunded/charged_back de un pago cuya recarga ya acreditó, los créditos se
// REVIERTEN automáticamente en la misma transacción que crea la fila del
// libro. La reversión NO lleva guardia de fondos (el saldo PUEDE quedar
// negativo a propósito: es la deuda que bloquea todo gasto hasta volver a
// cargar — la guardia atómica de gasto exige saldo >= importe). Idempotente
// por external_reference sintética `refund:{mpPaymentId}`: dos webhooks del
// mismo reembolso revierten una sola vez. Política: la reversión es SIEMPRE
// por el neto completo acreditado (un reembolso parcial devuelve todo — más
// simple y nunca favorable al usuario). No existe endpoint ni flujo de
// reembolso a mano: la única puerta de entrada es la re-consulta a MP.
export type ClawbackResult =
  | { ok: true; action: 'clawed_back' | 'already' | 'nothing_to_claw'; balanceCents: number };

export async function clawbackRecharge(
  mpPaymentId: string,
  mpStatus: string,
): Promise<ClawbackResult> {
  if (!mpPaymentId) {
    return { ok: true, action: 'nothing_to_claw', balanceCents: 0 };
  }
  const tx = await db.creditTransaction.findUnique({
    where: { mpPaymentId },
    select: { id: true, userId: true, status: true, type: true, amountCents: true },
  });
  if (!tx || tx.type !== 'recharge' || tx.status !== 'confirmed' || tx.amountCents <= 0) {
    // No hay recarga confirmada ligada a ese pago: nada que revertir.
    const bal = tx ? await getBalanceCents(tx.userId) : 0;
    return { ok: true, action: 'nothing_to_claw', balanceCents: bal };
  }
  try {
    await db.$transaction([
      db.creditTransaction.create({
        data: {
          userId: tx.userId,
          type: 'refund',
          status: 'confirmed',
          amountCents: -tx.amountCents, // revierte EXACTAMENTE el neto acreditado
          sourceApp: 'Reversión de recarga',
          externalReference: `refund:${mpPaymentId}`,
          detail: `El dinero de la recarga volvió a MercadoPago (${mpStatus}): los créditos se revierten (política de no-reembolso)`,
          confirmedAt: new Date(),
        },
      }),
      db.creditAccount.updateMany({
        where: { userId: tx.userId },
        data: { balanceCents: { decrement: tx.amountCents } },
      }),
      db.activityLog.create({
        data: {
          userId: tx.userId,
          type: 'credit_refund',
          detail: `Reversión automática de S/ ${(tx.amountCents / 100).toFixed(2)}: pago ${mpPaymentId} en estado ${mpStatus} (política de no-reembolso)`,
        },
      }),
    ]);
  } catch {
    // P2002 en external_reference `refund:{id}`: el mismo reembolso ya se
    // revirtió (dos webhooks en carrera). El saldo no se toca dos veces.
    return { ok: true, action: 'already', balanceCents: await getBalanceCents(tx.userId) };
  }
  return { ok: true, action: 'clawed_back', balanceCents: await getBalanceCents(tx.userId) };
}

export type SpendResult =
  | {
      ok: true;
      balanceCents: number;
      transactionId: string;
      debitedCents: number;
      already: boolean;
    }
  | { ok: false; error: string; code: 'insufficient' | 'duplicate_other_app' };

/** GASTO de una app (Bearer atpa_): débito atómico con guard de fondos en la
 *  propia consulta. Idempotente por (appId, externalReference): un reintento
 *  devuelve el resultado original SIN volver a cobrar. */
export async function spendCredits(input: {
  userId: string;
  cents: number;
  appId: string;
  appName: string;
  description: string;
  externalReference?: string;
}): Promise<SpendResult> {
  if (!Number.isInteger(input.cents) || input.cents <= 0 || input.cents > SPEND_MAX_CENTS) {
    return { ok: false, error: 'El importe no es un gasto válido.', code: 'insufficient' };
  }

  if (input.externalReference) {
    const existing = await db.creditTransaction.findUnique({
      where: { appId_externalReference: { appId: input.appId, externalReference: input.externalReference } },
      select: { id: true, amountCents: true, status: true, userId: true, type: true },
    });
    if (existing) {
      if (existing.userId !== input.userId || existing.type !== 'spend') {
        return {
          ok: false,
          error: 'La external_reference ya fue usada por otra operación.',
          code: 'duplicate_other_app',
        };
      }
      return {
        ok: true,
        balanceCents: await getBalanceCents(input.userId),
        transactionId: existing.id,
        debitedCents: Math.abs(existing.amountCents),
        already: true,
      };
    }
  }

  // El débito condicional ES el control de fondos: si el saldo no alcanza,
  // updateMany no toca ninguna fila y respondemos 402 sin tocar nada.
  const debited = await db.creditAccount.updateMany({
    where: { userId: input.userId, balanceCents: { gte: input.cents } },
    data: { balanceCents: { decrement: input.cents } },
  });
  if (debited.count === 0) {
    return {
      ok: false,
      error: 'Créditos insuficientes.',
      code: 'insufficient',
    };
  }

  try {
    const tx = await db.creditTransaction.create({
      data: {
        userId: input.userId,
        type: 'spend',
        status: 'confirmed',
        amountCents: -input.cents,
        sourceApp: input.appName.slice(0, 120),
        appId: input.appId,
        externalReference: input.externalReference || null,
        confirmedAt: new Date(),
        detail: input.description.replace(/[\r\n]+/g, ' ').trim().slice(0, 200),
      },
    });
    return {
      ok: true,
      balanceCents: await getBalanceCents(input.userId),
      transactionId: tx.id,
      debitedCents: input.cents,
      already: false,
    };
  } catch (e) {
    // P2002 en (appId, externalReference): carrera de reintentos de la MISMA
    // app para el MISMO usuario. El ganador de la carrera creó su fila: se
    // devuelve el débito sobrante y el resultado del ganador (contrato
    // idéntico al reintento secuencial). Hallazgo H1 de la auditoría v4: el
    // ganador solo cuenta si es del MISMO usuario y es un GASTO — un replay
    // concurrente con la referencia de OTRO usuario jamás debe responder
    // ok:true (la app entregaría el producto sin cobrarlo).
    const winner = input.externalReference
      ? await db.creditTransaction.findUnique({
          where: {
            appId_externalReference: {
              appId: input.appId,
              externalReference: input.externalReference,
            },
          },
          select: { id: true, amountCents: true, userId: true, type: true },
        })
      : null;
    if (winner && winner.userId === input.userId && winner.type === 'spend') {
      await db.creditAccount.updateMany({
        where: { userId: input.userId },
        data: { balanceCents: { increment: input.cents } },
      });
      return {
        ok: true,
        balanceCents: await getBalanceCents(input.userId),
        transactionId: winner.id,
        debitedCents: Math.abs(winner.amountCents),
        already: true,
      };
    }
    // Replay de la referencia de OTRO usuario (o fallo real sin ganador):
    // el débito se devuelve íntegro y la operación se rechaza — para la app
    // NO ocurrió ninguna venta.
    await db.creditAccount.updateMany({
      where: { userId: input.userId },
      data: { balanceCents: { increment: input.cents } },
    });
    return {
      ok: false,
      error: 'La external_reference ya fue usada por otra operación.',
      code: 'insufficient',
    };
  }
}

/** Últimas transacciones del usuario (el historial de «Mis créditos»). */
export async function listCreditTransactions(userId: string, take = 50) {
  return db.creditTransaction.findMany({
    where: { userId },
    orderBy: { createdAt: 'desc' },
    take,
    select: {
      id: true,
      type: true,
      status: true,
      amountCents: true,
      requestedCents: true,
      sourceApp: true,
      detail: true,
      createdAt: true,
      confirmedAt: true,
    },
  });
}

/** El claim de créditos que viaja en el id_token y el userinfo OIDC. */
export function creditClaims(balanceCents: number): Record<string, unknown> {
  return { credits: fromCents(balanceCents), credits_cents: balanceCents };
}
