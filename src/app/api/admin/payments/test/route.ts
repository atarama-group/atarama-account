// POST /api/admin/payments/test — enlace de pago de PRUEBA (solo owner),
// espejo de /api/admin/email/send: el botón manual de Admin · Pagos. Crea una
// preferencia REAL (se puede abandonar sin cobrar) para verificar al instante
// si el token del proveedor activo (o del entorno) funciona.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageApps } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { createPaymentLink, NO_PROVIDER_ERROR } from '@/lib/payments/payments';

const LIMIT = 5;
const WINDOW_MS = 60 * 1000;

const bodySchema = z
  .strictObject({
    amount: z.number().finite().min(0.5).max(1000),
    description: z.string().min(1).max(200),
  })
  .refine((b) => b.description.trim().length > 0)
  // Misma regla de céntimos que /api/payments (sin la trampa de coma flotante:
  // 19.99×100 = 1998.9999999999998 — comparar redondeado con tolerancia).
  .refine((b) => Math.abs(Math.round(b.amount * 100) - b.amount * 100) <= 1e-6);

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-payments-test', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageApps(me.role)) {
    return jsonError(403, 'Solo el owner crea enlaces de pago de prueba.');
  }

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;

  const result = await createPaymentLink({
    amount: body.amount,
    description: body.description,
    externalReference: `prueba-${Date.now()}`,
    sourceApp: 'Prueba manual',
  });

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: me.id,
    type: 'payment_create',
    detail: `Prueba manual: $${body.amount.toFixed(2)} USD — ${result.ok ? 'enlace creado' : `fallo — ${result.error}`} · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });

  if (!result.ok) {
    return jsonError(result.error === NO_PROVIDER_ERROR ? 503 : 502, result.error);
  }
  return NextResponse.json({ ok: true, url: result.url, paymentId: result.id });
}
