// POST /api/credits/verify — el botón «Verificar ahora» de las recargas
// pendientes: consulta MercadoPago por external_reference con el token del
// proveedor activo y confirma el abono si MP dice approved. Es el mismo
// camino que el webhook (misma confirmación idempotente), pero en manos del
// usuario: funciona aunque el webhook no esté configurado.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyRecharge, fromCents, getBalanceCents } from '@/lib/credits';

const LIMIT = 10;
const WINDOW_MS = 60 * 1000;

const bodySchema = z.strictObject({ transactionId: z.string().min(6).max(64) });

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'credits-verify', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, suspendedAt: true },
  });
  if (!me || me.suspendedAt) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;

  // SOLO las recargas del propio usuario: verificar la de otro es 404 genérico.
  const tx = await db.creditTransaction.findFirst({
    where: { id: body.transactionId, userId: me.id, type: 'recharge' },
    select: { id: true, externalReference: true, userId: true, status: true, amountCents: true },
  });
  if (!tx) return jsonError(404, 'Recarga no encontrada.');
  if (tx.status === 'confirmed') {
    // Hallazgo H2 de la auditoría v4: devolver el ABONO REAL (antes la
    // respuesta venía sin credited/balance y el panel pintaba "+ S/ 0.00").
    return NextResponse.json({
      ok: true,
      status: 'confirmed',
      credited: fromCents(tx.amountCents),
      balance: fromCents(await getBalanceCents(me.id)),
      already: true,
    });
  }
  if (tx.status !== 'pending') {
    return jsonError(409, 'La recarga ya no está pendiente.');
  }

  const result = await verifyRecharge(tx);
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: me.id,
    type: 'credit_recharge',
    detail: `Verificación de recarga: ${result.ok ? result.status : 'sin datos'} · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });

  if (!result.ok) return jsonError(502, result.error);
  if (result.status === 'confirmed') {
    // Notificación de dinero (v6.9): respeta User.notifyMoney y el opt-out.
    void notify({
      userId: me.id,
      kind: 'recharge_confirmed',
      detail: `S/ ${fromCents(result.creditedCents).toFixed(2)} acreditados a tu saldo`,
    });
    return NextResponse.json({
      ok: true,
      status: 'confirmed',
      credited: fromCents(result.creditedCents),
      balance: fromCents(result.balanceCents),
      already: result.already,
    });
  }
  if (result.status === 'rejected') {
    void notify({
      userId: me.id,
      kind: 'recharge_rejected',
      detail: 'el pago fue rechazado por MercadoPago',
    });
    return NextResponse.json({ ok: true, status: 'rejected' });
  }
  return NextResponse.json({ ok: true, status: 'still_pending' });
}
