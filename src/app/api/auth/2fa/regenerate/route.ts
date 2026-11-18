// POST /api/auth/2fa/regenerate — sustituye los códigos de recuperación por 10
// nuevos (por si se agotaron o se perdieron). Pide contraseña + código TOTP de
// la app: si perdiste la app, el camino es desactivar (con un código de
// recuperación) y volver a activar.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { generateRecoveryCodes, recoveryCodeHash, verifyTotp } from '@/lib/auth/totp';
import { openSecret } from '@/lib/auth/secret-box';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { DUMMY_HASH, verifyPassword } from '@/lib/auth/password';
import { twoFaDisableSchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, '2fa-regenerate', 10, 10 * 60 * 1000);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Necesitas una sesión activa.');

  const body = await parseBody(request, twoFaDisableSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { passwordHash: true, twoFactorSecret: true, twoFactorEnabled: true },
  });
  if (!user) return jsonError(401, 'Necesitas una sesión activa.');
  if (!user.twoFactorEnabled || !user.twoFactorSecret) {
    return jsonError(400, 'La verificación en dos pasos no está activada.');
  }

  const passwordOk = await verifyPassword(body.password, user.passwordHash ?? DUMMY_HASH);
  if (!passwordOk) return jsonError(400, 'La contraseña no es correcta.');

  // Regenerar exige la app autenticadora (un código de recuperación no basta:
  // con solo ellos un ladrón podría renovar los códigos que encuentra).
  if (
    !/^\d{6}$/.test(body.code.trim()) ||
    !verifyTotp(openSecret(user.twoFactorSecret), body.code)
  ) {
    return jsonError(400, 'Código de la app incorrecto.');
  }

  const codes = generateRecoveryCodes(10);
  await db.$transaction([
    db.recoveryCode.deleteMany({ where: { userId: session.userId } }),
    db.recoveryCode.createMany({
      data: codes.map((code) => ({
        userId: session.userId,
        codeHash: recoveryCodeHash(code),
      })),
    }),
  ]);

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: session.userId,
    type: '2fa_recovery_regenerated',
    detail: activityDetail(describeUserAgent(userAgent), ip),
    ip,
    userAgent,
  });
  void notify({ userId: session.userId, kind: '2fa_recovery_regenerated' });

  // Única respuesta con los códigos en claro.
  return NextResponse.json({ ok: true, recoveryCodes: codes });
}
