// POST /api/auth/2fa/verify — segundo paso del login con 2FA.
// Recibe el token de reto (challenge.ts) entregado tras validar la contraseña
// y el código TOTP o un código de recuperación. Solo aquí se crea la sesión.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { startDbSession } from '@/lib/auth/db-session';
import { verifyChallenge } from '@/lib/auth/challenge';
import { logActivity, activityDetail, purgeOldActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyTotpDelta, currentPeriod, recoveryCodeHash } from '@/lib/auth/totp';
import { openSecret } from '@/lib/auth/secret-box';
import { twoFaVerifySchema } from '@/lib/auth/validation';
import { guardApi, guardAccount, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { ACCOUNT_VERIFY_LIMIT, ACCOUNT_WINDOW_MS, bumpAccountAttempts, clearAccountAttempts, rateStore } from '@/lib/auth/rate-limit';

// Puerta del login: estricto. 10 intentos por IP cada 5 minutos (igual que el
// propio login: un atacante con la contraseña no puede machacar el código).
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, '2fa-verify', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, twoFaVerifySchema);
  if (body instanceof NextResponse) return body;

  const challenge = await verifyChallenge(body.challenge);
  if (!challenge) return jsonError(401, 'El intento ha caducado. Vuelve a iniciar sesión.');
  const userId = challenge.userId;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      twoFactorSecret: true,
      twoFactorEnabled: true,
      suspendedAt: true,
    },
  });
  // Si mientras tanto la 2FA se desactivó, la cuenta se suspendió o el usuario
  // ya no existe, el reto ya no vale: nada de entrar "por inercia".
  if (!user || user.suspendedAt || !user.twoFactorEnabled || !user.twoFactorSecret) {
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
    if (delta === null) {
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
    // Anti-replay ATÓMICO: cada paso de 30 s se consume UNA vez y la condición
    // vive DENTRO del UPDATE (no en un check previo). Dos peticiones
    // concurrentes con el mismo código interceptado (ventana ±1 paso) no
    // pueden ganar las dos: solo una ve count === 1. Y la sesión se crea
    // DESPUÉS de consumir el paso, nunca antes.
    const period = currentPeriod() + delta;
    const consumed = await db.user.updateMany({
      where: {
        id: user.id,
        OR: [{ twoFactorLastPeriod: null }, { twoFactorLastPeriod: { lt: period } }],
      },
      data: { twoFactorLastPeriod: period },
    });
    if (consumed.count !== 1) {
      await bumpAccountAttempts(acctKey);
      await logActivity({
        userId: user.id,
        type: 'login_failed',
        detail: `${activityDetail(device, ip)} · código ya utilizado (replay)`,
        ip,
        userAgent,
      });
      return jsonError(401, 'Código incorrecto. Inténtalo de nuevo.');
    }
  }

  // Código aceptado: el contador de fallos de esta cuenta, a cero.
  await clearAccountAttempts(acctKey);

  // El reto es de UN solo uso: se consume aquí, al aceptarse el código (no
  // antes: un código erróneo no obliga a re-login). Su TTL cubre de sobra la
  // vida del reto (5 min): aunque el reto se filtre, ya no canjea otra sesión.
  const freshChallenge = await (await rateStore()).putIfAbsent(
    `2fach:${challenge.jti}`,
    6 * 60 * 1000,
  );
  if (!freshChallenge) {
    await bumpAccountAttempts(acctKey);
    return jsonError(401, 'El intento ha caducado. Vuelve a iniciar sesión.');
  }

  // Detector de DISPOSITIVO NUEVO: mismo criterio que el login por contraseña
  // (antes de crear la sesión, para no descubrirse a sí misma).
  const knownIp = await db.session
    .findFirst({ where: { userId: user.id, ip }, select: { id: true } })
    .catch(() => ({ id: 'err' }));

  const jti = await createSession(user.id);
  await startDbSession(jti, user.id, ip, userAgent);
  // Última conexión completada (segundo paso superado): la muestra Admin · Usuarios.
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  // Política de retención (historial: 7 días): esta entrada también purga de
  // TODA la BD los eventos vencidos. Best-effort: jamás bloquea el acceso.
  await purgeOldActivity().catch(() => undefined);
  await logActivity({
    userId: user.id,
    type: 'login',
    detail: `${activityDetail(device, ip)} · con verificación en dos pasos`,
    ip,
    userAgent,
  });
  if (knownIp === null) {
    void notify({ userId: user.id, kind: 'new_device', detail: activityDetail(device, ip) });
  }

  return NextResponse.json({ username: user.username });
}
