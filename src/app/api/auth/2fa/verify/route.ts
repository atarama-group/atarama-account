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
import { verifyTotpDelta, currentPeriod, recoveryCodeHash } from '@/lib/auth/totp';
import { openSecret } from '@/lib/auth/secret-box';
import { twoFaVerifySchema } from '@/lib/auth/validation';
import { guardApi, guardAccount, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { ACCOUNT_VERIFY_LIMIT, ACCOUNT_WINDOW_MS, bumpAccountAttempts, clearAccountAttempts } from '@/lib/auth/rate-limit';

// Puerta del login: estricto. 10 intentos por IP cada 5 minutos (igual que el
// propio login: un atacante con la contraseña no puede machacar el código).
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, '2fa-verify', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, twoFaVerifySchema);
  if (body instanceof NextResponse) return body;

  const userId = await verifyChallenge(body.challenge);
  if (!userId) return jsonError(401, 'El intento ha caducado. Vuelve a iniciar sesión.');

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      twoFactorSecret: true,
      twoFactorEnabled: true,
      twoFactorLastPeriod: true,
    },
  });
  // Si mientras tanto la 2FA se desactivó o el usuario ya no existe, el reto
  // ya no vale: nada de entrar "por inercia".
  if (!user || !user.twoFactorEnabled || !user.twoFactorSecret) {
    return jsonError(401, 'El intento ha caducado. Vuelve a iniciar sesión.');
  }

  // Throttle por CUENTA: el código es de 6 dígitos, así que el que tenga la
  // contraseña (o el reto) no va a machacarlo tampoco rotando IPs.
  const acctKey = `2fa:${user.id}`;
  const accountBlocked = await guardAccount(acctKey, ACCOUNT_VERIFY_LIMIT, ACCOUNT_WINDOW_MS);
  if (accountBlocked) return accountBlocked;

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const device = describeUserAgent(userAgent);

  // Paso TOTP consumido (solo se llena en la rama TOTP; los códigos de
  // recuperación ya son de un solo uso por sí mismos).
  let acceptedPeriod: number | null = null;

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
      await bumpAccountAttempts(acctKey);
      await logActivity({
        userId: user.id,
        type: 'login_failed',
        detail: `${activityDetail(device, ip)} · código de recuperación no válido`,
        ip,
        userAgent,
      });
      return jsonError(401, 'Código de recuperación no válido.');
    }
  } else {
    const delta = verifyTotpDelta(openSecret(user.twoFactorSecret), body.code ?? '');
    // Anti-replay: cada paso de 30 s solo se puede consumir UNA vez. Un código
    // interceptado dentro de su ventana (±1 paso) ya no vale: o es de un paso
    // anterior al último gastado, o es exactamente el paso ya consumido.
    const period = delta === null ? null : currentPeriod() + delta;
    if (period === null || (user.twoFactorLastPeriod !== null && period <= user.twoFactorLastPeriod)) {
      await bumpAccountAttempts(acctKey);
      await logActivity({
        userId: user.id,
        type: 'login_failed',
        detail: `${activityDetail(device, ip)} · verificación en dos pasos fallida`,
        ip,
        userAgent,
      });
      return jsonError(401, 'Código incorrecto. Inténtalo de nuevo.');
    }
    acceptedPeriod = period;
  }

  // Código aceptado: el contador de fallos de esta cuenta, a cero.
  await clearAccountAttempts(acctKey);

  const jti = await createSession(user.id);
  await startDbSession(jti, user.id, ip, userAgent);
  if (acceptedPeriod !== null) {
    // El paso TOTP usado queda consumido para siempre (anti-replay).
    await db.user.update({
      where: { id: user.id },
      data: { twoFactorLastPeriod: acceptedPeriod },
    });
  }
  await logActivity({
    userId: user.id,
    type: 'login',
    detail: `${activityDetail(device, ip)} · con verificación en dos pasos`,
    ip,
    userAgent,
  });

  return NextResponse.json({ username: user.username });
}
