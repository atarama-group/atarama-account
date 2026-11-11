// POST /api/auth/2fa/verify — segundo paso del login con 2FA.
// Recibe el token de reto (challenge.ts) entregado tras validar la contraseña
// y el código TOTP o un código de recuperación. Solo aquí se crea la sesión.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { startDbSession } from '@/lib/auth/db-session';
import { verifyChallenge } from '@/lib/auth/challenge';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyTotp, recoveryCodeHash } from '@/lib/auth/totp';
import { twoFaVerifySchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

// Puerta del login: estricto. 10 intentos por IP cada 5 minutos (igual que el
// propio login: un atacante con la contraseña no puede machacar el código).
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = guardApi(request, '2fa-verify', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, twoFaVerifySchema);
  if (body instanceof NextResponse) return body;

  const userId = await verifyChallenge(body.challenge);
  if (!userId) return jsonError(401, 'El intento ha caducado. Vuelve a iniciar sesión.');

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, username: true, twoFactorSecret: true, twoFactorEnabled: true },
  });
  // Si mientras tanto la 2FA se desactivó o el usuario ya no existe, el reto
  // ya no vale: nada de entrar "por inercia".
  if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
    return jsonError(401, 'El intento ha caducado. Vuelve a iniciar sesión.');
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const device = describeUserAgent(userAgent);

  if (body.recoveryCode) {
    // Gasto atómico del código: updateMany exige que siga sin usar. Si dos
    // intentos lo usan a la vez, solo uno gana.
    const spent = await db.recoveryCode.updateMany({
      where: {
        codeHash: recoveryCodeHash(body.recoveryCode),
        userId: user.id,
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });
    if (spent.count !== 1) {
      await logActivity({
        userId: user.id,
        type: 'login_failed',
        detail: `${activityDetail(device, ip)} · código de recuperación no válido`,
        ip,
        userAgent,
      });
      return jsonError(401, 'Código de recuperación no válido.');
    }
  } else if (!verifyTotp(user.twoFactorSecret, body.code ?? '')) {
    await logActivity({
      userId: user.id,
      type: 'login_failed',
      detail: `${activityDetail(device, ip)} · verificación en dos pasos fallida`,
      ip,
      userAgent,
    });
    return jsonError(401, 'Código incorrecto. Inténtalo de nuevo.');
  }

  const jti = await createSession(user.id);
  await startDbSession(jti, user.id, ip, userAgent);
  await logActivity({
    userId: user.id,
    type: 'login',
    detail: `${activityDetail(device, ip)} · con verificación en dos pasos`,
    ip,
    userAgent,
  });

  return NextResponse.json({ username: user.username });
}
