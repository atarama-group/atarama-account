// POST /api/credits/recharge — el botón «Recargar» de Mis créditos. Crea la
// fila pendiente del libro y el enlace de pago en SOLES (PEN) con el
// proveedor activo de MercadoPago; el usuario paga y el crédito entra cuando
// el pago se verifica (webhook o «Verificar ahora»). Se acredita el NETO que
// MP deposita tras su comisión — nunca el importe solicitado.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { createRechargeIntent, toCents, RECHARGE_MIN_CENTS, RECHARGE_MAX_CENTS } from '@/lib/credits';

const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;

const bodySchema = z
  .strictObject({
    amount: z.number().finite(),
  })
  .refine((b) => {
    const cents = toCents(b.amount);
    return cents !== null && cents >= RECHARGE_MIN_CENTS && cents <= RECHARGE_MAX_CENTS;
  });

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'credits-recharge', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true, suspendedAt: true },
  });
  if (!me || me.suspendedAt) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;

  const cents = toCents(body.amount) ?? 0;
  const result = await createRechargeIntent(me.id, cents);

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: me.id,
    type: 'credit_recharge',
    detail: `Recarga solicitada: S/ ${(cents / 100).toFixed(2)} — ${result.ok ? 'enlace creado' : `fallo — ${result.error}`} · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });

  if (!result.ok) return jsonError(502, result.error);
  return NextResponse.json({
    ok: true,
    transactionId: result.transactionId,
    url: result.url,
    reference: result.reference,
  });
}
