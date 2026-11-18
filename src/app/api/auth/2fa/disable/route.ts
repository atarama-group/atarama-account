// POST /api/auth/2fa/disable — apaga el 2FA. Pide contraseña + código (TOTP o
// de recuperación: si perdiste la app, un código de recuperación te saca).
// Borra el secreto y todos los códigos de recuperación.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { normalizeRecoveryCode, recoveryCodeHash, verifyTotp } from '@/lib/auth/totp';
import { openSecret } from '@/lib/auth/secret-box';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { DUMMY_HASH, verifyPassword } from '@/lib/auth/password';
import { twoFaDisableSchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, '2fa-disable', 10, 10 * 60 * 1000);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Necesitas una sesión activa.');

  const body = await parseBody(request, twoFaDisableSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      username: true,
      passwordHash: true,
      twoFactorSecret: true,
      twoFactorEnabled: true,
    },
  });
  if (!user) return jsonError(401, 'Necesitas una sesión activa.');
  if (!user.twoFactorEnabled || !user.twoFactorSecret) {
    return jsonError(400, 'La verificación en dos pasos no está activada.');
  }

  // Reautenticación por contraseña (patrón de Google: acciones sensibles piden
  // la contraseña aunque la sesión esté viva).
  const passwordOk = await verifyPassword(body.password, user.passwordHash ?? DUMMY_HASH);
  if (!passwordOk) return jsonError(400, 'La contraseña no es correcta.');

  // El código vale si es TOTP vigente o un código de recuperación no gastado.
  const isTotp = /^\d{6}$/.test(normalizeRecoveryCode(body.code));
  let codeOk = false;
  if (isTotp) {
    codeOk = verifyTotp(openSecret(user.twoFactorSecret), body.code);
  } else {
    const spent = await db.recoveryCode.updateMany({
      where: {
        codeHash: recoveryCodeHash(body.code),
        userId: user.id,
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });
    codeOk = spent.count === 1;
  }
  if (!codeOk) return jsonError(400, 'Código incorrecto.');

  await db.$transaction([
    db.user.update({
      where: { id: user.id },
      data: { twoFactorEnabled: false, twoFactorSecret: null, twoFactorLastPeriod: null },
    }),
    db.recoveryCode.deleteMany({ where: { userId: user.id } }),
  ]);

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: user.id,
    type: '2fa_disabled',
    detail: activityDetail(describeUserAgent(userAgent), ip),
    ip,
    userAgent,
  });
  void notify({ userId: user.id, kind: '2fa_disabled' });

  return NextResponse.json({ ok: true });
}
