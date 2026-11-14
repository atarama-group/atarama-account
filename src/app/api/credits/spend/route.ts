// POST /api/credits/spend — el endpoint que las apps hermanas llaman para
// COBRAR créditos de un usuario (el gasto real dentro de cada app).
//
//   POST /api/credits/spend
//   Authorization: Bearer atpa_…
//   {"userId":"<sub OIDC>","amount":5.5,"description":"Compra de vidas",
//    "externalReference":"order-123"}
//   → 200 {ok:true, balance:6.2, balanceCents:620, transactionId, debited:5.5}
//   → 402 si no alcanza · 400 cuerpo inválido · 401 clave inválida
//
// La clave es la MISMA clave de cobro de las apps del grupo (atpa_, espacios
// separados: la de email no sirve aquí y viceversa). El débito es atómico y
// el reintento con la misma external_reference NO cobra dos veces.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { rateLimit } from '@/lib/auth/rate-limit';
import { parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyPaymentKey } from '@/lib/payments/appkeys';
import { spendCredits, toCents, fromCents, SPEND_MAX_CENTS } from '@/lib/credits';
import { db } from '@/lib/db';

const LIMIT_MINUTE = 60;
const LIMIT_HOUR = 600;
const WINDOW_MINUTE = 60 * 1000;
const WINDOW_HOUR = 60 * 60 * 1000;

const bodySchema = z
  .strictObject({
    userId: z.string().min(6).max(64),
    amount: z.number().finite(),
    description: z.string().min(1).max(200),
    externalReference: z.string().min(1).max(120).optional(),
  })
  .refine((b) => {
    const cents = toCents(b.amount);
    return cents !== null && cents > 0 && cents <= SPEND_MAX_CENTS;
  })
  .refine((b) => b.description.trim().length > 0);

export async function POST(request: NextRequest) {
  // Autenticación por clave ANTES que el cuerpo (sin oráculo de validación).
  const auth = request.headers.get('authorization') ?? '';
  const rawKey = auth.match(/^bearer\s+(\S+)$/i)?.[1] ?? '';
  const key = await verifyPaymentKey(rawKey);
  if (!key) return jsonError(401, 'Clave de cobro inválida.');

  // Límites por CLAVE (no por IP: una app legítima sirve a miles de IPs).
  const blockedMin = await rateLimit(`credits-key:${key.id}`, LIMIT_MINUTE, WINDOW_MINUTE);
  if (!blockedMin.ok) {
    const response = jsonError(429, 'Demasiadas operaciones de créditos. Espera un momento.');
    response.headers.set('Retry-After', String(blockedMin.retryAfterSeconds));
    return response;
  }
  const blockedHour = await rateLimit(`credits-key-h:${key.id}`, LIMIT_HOUR, WINDOW_HOUR);
  if (!blockedHour.ok) {
    const response = jsonError(429, 'Demasiadas operaciones de créditos esta hora.');
    response.headers.set('Retry-After', String(blockedHour.retryAfterSeconds));
    return response;
  }

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({
    where: { id: body.userId },
    select: { id: true, suspendedAt: true },
  });
  if (!user) return jsonError(404, 'Usuario no encontrado.');
  if (user.suspendedAt) return jsonError(403, 'El usuario está suspendido.');

  const cents = toCents(body.amount) ?? 0;
  const result = await spendCredits({
    userId: user.id,
    cents,
    appId: key.id,
    appName: key.name,
    description: body.description,
    externalReference: body.externalReference,
  });

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: user.id,
    type: 'credit_spend',
    detail: `Gasto en ${key.name}: S/ ${(cents / 100).toFixed(2)} — ${result.ok ? `saldo S/ ${(result.balanceCents / 100).toFixed(2)}` : result.error} · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });

  if (!result.ok) {
    const status = result.code === 'insufficient' ? 402 : 409;
    return jsonError(status, result.error);
  }
  return NextResponse.json({
    ok: true,
    balance: fromCents(result.balanceCents),
    balanceCents: result.balanceCents,
    debited: fromCents(result.debitedCents),
    transactionId: result.transactionId,
    already: result.already,
  });
}
