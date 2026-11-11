// POST /api/auth/2fa/enable — confirma el alta de 2FA con un código válido de
// la app autenticadora y entrega los 10 códigos de recuperación (UNA sola vez:
// en BD solo quedan sus hashes SHA-256).
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { generateRecoveryCodes, recoveryCodeHash, verifyTotp } from '@/lib/auth/totp';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { twoFaEnableSchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, '2fa-enable', 10, 10 * 60 * 1000);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Necesitas una sesión activa.');

  const body = await parseBody(request, twoFaEnableSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { twoFactorSecret: true, twoFactorEnabled: true },
  });
  if (!user) return jsonError(401, 'Necesitas una sesión activa.');
  if (user.twoFactorEnabled) return jsonError(400, 'La verificación en dos pasos ya está activada.');
  if (!user.twoFactorSecret) return jsonError(400, 'Genera primero el código QR (paso 1).');

  if (!verifyTotp(user.twoFactorSecret, body.code)) {
    return jsonError(400, 'Código incorrecto. Comprueba que el QR está bien escaneado.');
  }

  // Códigos nuevos: limpiamos restos de altas anteriores y guardamos solo hashes.
  const codes = generateRecoveryCodes(10);
  await db.$transaction([
    db.recoveryCode.deleteMany({ where: { userId: session.userId } }),
    db.user.update({
      where: { id: session.userId },
      data: { twoFactorEnabled: true },
    }),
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
    type: '2fa_enabled',
    detail: activityDetail(describeUserAgent(userAgent), ip),
    ip,
    userAgent,
  });

  // Única respuesta con los códigos en claro.
  return NextResponse.json({ ok: true, recoveryCodes: codes });
}
