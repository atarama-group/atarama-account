// GET /api/auth/2fa/status — ¿2FA activada y cuántos códigos de recuperación quedan?
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { jsonError } from '@/lib/auth/guard';

export async function GET() {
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
