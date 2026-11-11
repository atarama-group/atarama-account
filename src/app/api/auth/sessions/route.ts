// POST /api/auth/sessions — gestión de sesiones activas (pestaña Seguridad).
//   GET    → lista de sesiones vivas del usuario (marcando la actual).
//   DELETE → cierra UNA sesión {sessionId} o TODAS las demás {all:true}.
// El propio dueño solo puede tocar sus sesiones: userId sale de la cookie.
import { NextRequest, NextResponse } from 'next/server';
import { getSession } from '@/lib/auth/session';
import {
  listActiveSessions,
  revokeDbSession,
  revokeOtherDbSessions,
} from '@/lib/auth/db-session';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { z } from 'zod';

const LIMIT = 20; // anti abuso del listado
const WINDOW_MS = 60 * 1000;

const revokeSchema = z
  .object({
    sessionId: z.string().min(10).max(64).optional(),
    all: z.boolean().optional(),
  })
  .refine((v) => v.all === true || typeof v.sessionId === 'string', {
    message: 'Indica sessionId o all:true',
  });

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'sessions-list', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const { sessions, total } = await listActiveSessions(session.userId);
  return NextResponse.json({
    current: session.jti,
    total,
    sessions: sessions.map((row) => ({
      id: row.id,
      userAgent: row.userAgent,
      ip: row.ip,
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
      current: row.id === session.jti,
    })),
  });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'sessions-revoke', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, revokeSchema);
  if (body instanceof NextResponse) return body;

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const device = describeUserAgent(userAgent);

  if (body.all) {
    const count = await revokeOtherDbSessions(session.userId, session.jti);
    await logActivity({
      userId: session.userId,
      type: 'session_revoked',
      detail: `Se cerraron ${count} ${count === 1 ? 'sesión' : 'sesiones'} en otros dispositivos`,
      ip,
      userAgent,
    });
    return NextResponse.json({ ok: true, closed: count, currentClosed: false });
  }

  const target = body.sessionId as string;
  const closed = await revokeDbSession(session.userId, target);
  if (!closed) return jsonError(404, 'Esa sesión ya no está activa.');

  const currentClosed = target === session.jti;
  await logActivity({
    userId: session.userId,
    type: 'session_revoked',
    detail: currentClosed
      ? `Cerraste esta sesión (${device} · ${ip})`
      : `Cerraste una sesión desde este dispositivo (${device})`,
    ip,
    userAgent,
  });
  return NextResponse.json({ ok: true, closed: 1, currentClosed });
}
