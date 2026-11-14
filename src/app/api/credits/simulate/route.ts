// POST /api/credits/simulate — SOLO QA. Simula que MercadoPago aprobó un
// pago, pasando por el MISMO código de confirmación que el webhook y el
// botón «Verificar» (confirmRecharge). Está cerrado por DOBLE puerta:
//   1) la variable de entorno CREDITS_SIM=1 (solo la batería de pruebas la
//      exporta; en producción la variable no existe → 404 genérico);
//   2) sesión de owner (por si alguien pegara la variable en un entorno real).
// El pentest verifica que sin la variable el endpoint NO existe.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { confirmRecharge, clawbackRecharge, composeReferenceForQA, toCents, fromCents, RECHARGE_MAX_CENTS } from '@/lib/credits';

const LIMIT = 20;
const WINDOW_MS = 60 * 1000;

const bodySchema = z.strictObject({
  userId: z.string().min(6).max(64),
  net: z.number().finite().optional(), // neto de MP en soles (solo approve)
  action: z.enum(['approve', 'refund']).default('approve'), // refund = MP informa que el dinero volvió
  externalReference: z.string().min(6).max(160).optional(),
  mpPaymentId: z.string().min(1).max(64).optional(),
});

export async function POST(request: NextRequest) {
  if (process.env.CREDITS_SIM !== '1') return jsonError(404, 'No encontrado.');
  const blocked = await guardApi(request, 'credits-simulate', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  if (!me || me.role !== 'owner') return jsonError(403, 'Solo el owner en entorno de QA.');

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({ where: { id: body.userId }, select: { id: true } });
  if (!user) return jsonError(404, 'Usuario no encontrado.');

  // Modo REFUND: simula que MercadoPago informa que el DINERO VOLVIÓ (refund
  // o contracargo) para una recarga ya confirmada. Pasa por el MISMO
  // clawbackRecharge que el webhook (política de no-reembolso de la v5).
  if (body.action === 'refund') {
    if (body.net !== undefined) return jsonError(400, 'La reversión no lleva neto.');
    if (!body.externalReference) {
      return jsonError(400, 'La reversión requiere la external_reference de la recarga.');
    }
    const tx = await db.creditTransaction.findUnique({
      where: { externalReference: composeReferenceForQA(body.externalReference) },
      select: { id: true, userId: true, type: true, status: true, mpPaymentId: true },
    });
    if (!tx || tx.userId !== user.id || tx.type !== 'recharge') {
      return jsonError(404, 'Recarga no encontrada para revertir.');
    }
    if (tx.status !== 'confirmed' || !tx.mpPaymentId) {
      return jsonError(409, 'La recarga no está confirmada: nada que revertir.');
    }
    const claw = await clawbackRecharge(tx.mpPaymentId, 'refunded');
    return NextResponse.json({
      ok: true,
      action: claw.action,
      balance: fromCents(claw.balanceCents),
      balanceCents: claw.balanceCents,
      transactionId: tx.id,
    });
  }

  if (body.net === undefined) return jsonError(400, 'Falta el neto a acreditar.');
  const netCents = toCents(body.net);
  if (netCents === null || netCents <= 0 || netCents > RECHARGE_MAX_CENTS) {
    return jsonError(400, 'El neto no es un importe válido.');
  }

  let txId: string;
  if (body.externalReference) {
    const existing = await db.creditTransaction.findUnique({
      where: { externalReference: composeReferenceForQA(body.externalReference) },
      select: { id: true },
    });
    if (existing) {
      txId = existing.id; // reintento: la confirmación es idempotente
    } else {
      const tx = await db.creditTransaction.create({
        data: {
          userId: user.id,
          type: 'recharge',
          status: 'pending',
          amountCents: 0,
          requestedCents: netCents,
          sourceApp: 'Recarga de créditos',
          externalReference: composeReferenceForQA(body.externalReference),
          detail: 'Recarga simulada (QA)',
        },
      });
      txId = tx.id;
    }
  } else {
    const tx = await db.creditTransaction.create({
      data: {
        userId: user.id,
        type: 'recharge',
        status: 'pending',
        amountCents: 0,
        requestedCents: netCents,
        sourceApp: 'Recarga de créditos',
        externalReference: composeReferenceForQA(
          `sim-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`,
        ),
        detail: 'Recarga simulada (QA)',
      },
    });
    txId = tx.id;
  }

  const result = await confirmRecharge(txId, body.mpPaymentId ?? `sim-${txId}`, netCents);
  const ip = clientIp(request);
  await db.activityLog.create({
    data: {
      userId: user.id,
      type: 'credit_recharge',
      detail: `Recarga simulada (QA): S/ ${(netCents / 100).toFixed(2)} · ${ip}`,
      ip,
      userAgent: request.headers.get('user-agent') ?? '',
    },
  });
  if (!result.ok) return jsonError(409, result.error);
  return NextResponse.json({
    ok: true,
    credited: fromCents(result.creditedCents),
    balance: fromCents(result.balanceCents),
    already: result.already,
    transactionId: txId,
  });
}
