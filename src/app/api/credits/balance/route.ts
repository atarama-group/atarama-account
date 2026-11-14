// GET /api/credits/balance?userId=… — las apps hermanas consultan el saldo
// VIGENTE de un usuario con su clave de cobro (los claims del id_token son
// una foto del momento del login; el saldo vivo se pregunta aquí).
import { NextRequest, NextResponse } from 'next/server';
import { rateLimit } from '@/lib/auth/rate-limit';
import { jsonError } from '@/lib/auth/guard';
import { verifyPaymentKey } from '@/lib/payments/appkeys';
import { fromCents, getBalanceCents } from '@/lib/credits';
import { db } from '@/lib/db';

const LIMIT = 120;
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const auth = request.headers.get('authorization') ?? '';
  const rawKey = auth.match(/^bearer\s+(\S+)$/i)?.[1] ?? '';
  const key = await verifyPaymentKey(rawKey);
  if (!key) return jsonError(401, 'Clave de cobro inválida.');

  const blocked = await rateLimit(`credits-balance-key:${key.id}`, LIMIT, WINDOW_MS);
  if (!blocked.ok) {
    const response = jsonError(429, 'Demasiadas consultas. Espera un momento.');
    response.headers.set('Retry-After', String(blocked.retryAfterSeconds));
    return response;
  }

  const userId = request.nextUrl.searchParams.get('userId') ?? '';
  if (userId.length < 6 || userId.length > 64) {
    return jsonError(400, 'Falta el userId del usuario.');
  }
  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true },
  });
  if (!user) return jsonError(404, 'Usuario no encontrado.');

  const balanceCents = await getBalanceCents(user.id);
  return NextResponse.json(
    { balance: fromCents(balanceCents), balanceCents, currency: 'PEN' },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
