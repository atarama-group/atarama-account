// POST /api/auth/login — entra con username + contraseña
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { startDbSession } from '@/lib/auth/db-session';
import { signChallenge } from '@/lib/auth/challenge';
import { logActivity, activityDetail, purgeOldActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyPassword, DUMMY_HASH } from '@/lib/auth/password';
import { loginSchema } from '@/lib/auth/validation';
import { guardApi, guardAccount, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { ACCOUNT_LOGIN_LIMIT, ACCOUNT_WINDOW_MS, bumpAccountAttempts, clearAccountAttempts } from '@/lib/auth/rate-limit';

// Anti fuerza bruta: máx. 10 intentos por IP cada 5 minutos.
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'login', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, loginSchema);
  if (body instanceof NextResponse) return body;

  // Throttle por CUENTA (independiente de la IP): quien rota IPs se salta el
  // límite por IP, pero el contador de la cuenta sigue creciendo. Mensaje
  // idéntico al límite por IP: no delata si la cuenta existe. Se cuenta TODO
  // fallo (también usuarios inexistentes) para que el 429 no enumere cuentas.
  const acctKey = `login:${body.username}`;
  const accountBlocked = await guardAccount(acctKey, ACCOUNT_LOGIN_LIMIT, ACCOUNT_WINDOW_MS);
  if (accountBlocked) return accountBlocked;

  const user = await db.user.findUnique({ where: { username: body.username } });
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const device = describeUserAgent(userAgent);

  // Si el usuario no existe comparamos contra un hash ficticio:
  // el tiempo de respuesta no delata qué usernames existen.
  const valid = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !valid) {
    // Intento fallido para esta cuenta (con usuario o sin él: igual de contado).
    await bumpAccountAttempts(acctKey);
    // Testigo del intento fallido (solo si la cuenta existe: sin usuario real
    // no hay a quién adjuntarle el evento).
    if (user) {
      await logActivity({
        userId: user.id,
        type: 'login_failed',
        detail: activityDetail(device, ip),
        ip,
        userAgent,
      });
    }
    return jsonError(401, 'Usuario o contraseña incorrectos.');
  }

  // La contraseña ya es correcta: el contador de fallos de esta cuenta, a cero.
  await clearAccountAttempts(acctKey);

  // Cuenta suspendida desde Admin · Usuarios: ni sesiones ni retos de 2FA.
  // El mensaje es claro (llegó aquí con la contraseña correcta: es su cuenta).
  if (user.suspendedAt) {
    await logActivity({
      userId: user.id,
      type: 'login_failed',
      detail: `Cuenta suspendida · ${activityDetail(device, ip)}`,
      ip,
      userAgent,
    });
    return jsonError(403, 'Tu cuenta está suspendida. Contacta al equipo de Atarama.');
  }

  // 2FA activada: la contraseña no basta. Sin sesión todavía — solo un reto
  // efímero (5 min) que el segundo paso (/api/auth/2fa/verify) canjea por una
  // sesión real tras comprobar el código TOTP o un código de recuperación.
  if (user.twoFactorEnabled && user.twoFactorSecret) {
    const challenge = await signChallenge(user.id);
    return NextResponse.json({ twoFactorRequired: true, challenge });
  }

  // Detector de DISPOSITIVO NUEVO (aviso por correo): si esta cuenta ya tuvo
  // una sesión desde esta misma IP, no es novedad; si nunca hubo ninguna, el
  // primer login tampoco es la alarma (el usuario acaba de crear la cuenta).
  // Se consulta ANTES de crear la fila de sesión — la sesión nueva no debe
  // descubrirse a sí misma. Best-effort: un fallo no bloquea la entrada.
  const knownIp = await db.session
    .findFirst({ where: { userId: user.id, ip }, select: { id: true } })
    .catch(() => ({ id: 'err' }));

  const jti = await createSession(user.id);
  await startDbSession(jti, user.id, ip, userAgent);
  // Última conexión completada: la muestra Admin · Usuarios.
  await db.user.update({ where: { id: user.id }, data: { lastLoginAt: new Date() } });
  // Política de retención (historial: 7 días): cada entrada purga de TODA la
  // BD los eventos vencidos, no solo los de esta cuenta. Best-effort: jamás
  // bloquea el login.
  await purgeOldActivity().catch(() => undefined);
  await logActivity({
    userId: user.id,
    type: 'login',
    detail: activityDetail(device, ip),
    ip,
    userAgent,
  });
  if (knownIp === null) {
    void notify({ userId: user.id, kind: 'new_device', detail: activityDetail(device, ip) });
  }
  return NextResponse.json({ username: user.username });
}
