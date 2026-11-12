// GET /api/auth/2fa/status — ¿2FA activada y cuántos códigos de recuperación quedan?
// Con rate limit como el resto del API: la auditoría no deja endpoints sin tope,
// aunque este sea de lectura y requiera sesión.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { guardApi, jsonError } from '@/lib/auth/guard';

const LIMIT = 30; // la tarjeta de 2FA lo consulta al abrir el modal
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, '2fa-status', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Necesitas una sesión activa.');

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { twoFactorEnabled: true },
  });

  const recoveryCodesLeft = await db.recoveryCode.count({
    where: { userId: session.userId, usedAt: null },
  });

  return NextResponse.json({
    enabled: user?.twoFactorEnabled ?? false,
    recoveryCodesLeft,
  });
}
