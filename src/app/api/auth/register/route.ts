// POST /api/auth/register — crea la cuenta (username + contraseña generada por el sistema)
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { startDbSession } from '@/lib/auth/db-session';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { hashPassword } from '@/lib/auth/password';
import { registerSchema, RESERVED_USERNAMES } from '@/lib/auth/validation';
import { roleForUsername } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

// Anti abuso: máx. 5 registros por IP cada 10 minutos.
const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'register', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, registerSchema);
  if (body instanceof NextResponse) return body;

  const username = body.username;
  // Reservados y ocupados devuelven el MISMO error: no se filtra información.
  if (RESERVED_USERNAMES.has(username)) return jsonError(409, 'Ese username no está disponible.');
  const exists = await db.user.findUnique({ where: { username } });
  if (exists) return jsonError(409, 'Ese username no está disponible.');

  // "owner" es el único username que nace owner (bootstrap del dueño).
  const user = await db.user.create({
    data: {
      username,
      passwordHash: await hashPassword(body.password),
      role: roleForUsername(username),
    },
  });

  const jti = await createSession(user.id); // cuenta creada → sesión iniciada
  await startDbSession(jti, user.id, clientIp(request), request.headers.get('user-agent') ?? '');
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: user.id,
    type: 'register',
    detail: activityDetail(describeUserAgent(userAgent), ip),
    ip,
    userAgent,
  });
  return NextResponse.json({ username: user.username, role: user.role }, { status: 201 });
}
