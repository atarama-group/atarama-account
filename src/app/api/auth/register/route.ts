// POST /api/auth/register — crea la cuenta (username + contraseña generada por el sistema)
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { startDbSession } from '@/lib/auth/db-session';
import { logActivity, activityDetail, purgeOldActivity } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { hashPassword } from '@/lib/auth/password';
import { registerSchema, RESERVED_USERNAMES } from '@/lib/auth/validation';
import { roleForUsername } from '@/lib/auth/roles';
import { TERMS_VERSION } from '@/lib/terms';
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
  // v6.8 — cierre del owner-claim: la promoción por username era una carrera
  // de bootstrap (en una BD fresca pública, el PRIMERO que registrara "owner"
  // nacía dueño de todo: credenciales MP, claves de email, apps OIDC, saldos).
  // Ahora "owner" se comporta como reservado salvo ALLOW_OWNER_CLAIM=1, y la
  // única puerta del dueño es scripts/seed-owner.mjs (escribe directo a la BD).
  if (roleForUsername(username) === 'owner' && process.env.ALLOW_OWNER_CLAIM !== '1') {
    return jsonError(409, 'Ese username no está disponible.');
  }
  const exists = await db.user.findUnique({ where: { username } });
  if (exists) return jsonError(409, 'Ese username no está disponible.');

  // Carrera: si dos peticiones registran el mismo username a la vez, el índice
  // único decide y Prisma lanza P2002 — mismo 409 que el caso "ya existe",
  // nunca un 500 con stack en los logs del cliente.
  let user;
  try {
    user = await db.user.create({
      data: {
        username,
        passwordHash: await hashPassword(body.password),
        role: roleForUsername(username),
        lastLoginAt: new Date(), // crear la cuenta ya es entrar en ella
        // El consentimiento ya fue exigido por registerSchema (refine): aquí
        // solo se sella la prueba — qué versión aceptó y cuándo.
        termsAcceptedAt: new Date(),
        termsVersion: TERMS_VERSION,
      },
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      return jsonError(409, 'Ese username no está disponible.');
    }
    throw error;
  }

  const jti = await createSession(user.id); // cuenta creada → sesión iniciada
  await startDbSession(jti, user.id, clientIp(request), request.headers.get('user-agent') ?? '');
  // Política de retención (historial: 7 días): crear la cuenta también purga
  // el historial vencido de TODA la BD. Best-effort: jamás bloquea el registro.
  await purgeOldActivity().catch(() => undefined);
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
