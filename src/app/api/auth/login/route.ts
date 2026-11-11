// POST /api/auth/login — entra con username + contraseña
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { startDbSession } from '@/lib/auth/db-session';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyPassword, DUMMY_HASH } from '@/lib/auth/password';
import { loginSchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

// Anti fuerza bruta: máx. 10 intentos por IP cada 5 minutos.
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = guardApi(request, 'login', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, loginSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({ where: { username: body.username } });
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const device = describeUserAgent(userAgent);

  // Si el usuario no existe comparamos contra un hash ficticio:
  // el tiempo de respuesta no delata qué usernames existen.
  const valid = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !valid) {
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

  const jti = await createSession(user.id);
  await startDbSession(jti, user.id, ip, userAgent);
  await logActivity({
    userId: user.id,
    type: 'login',
    detail: activityDetail(device, ip),
    ip,
    userAgent,
  });
  return NextResponse.json({ username: user.username });
}
