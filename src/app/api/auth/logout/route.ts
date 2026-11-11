// POST /api/auth/logout — cierra la sesión actual.
// Revoca su fila en la tabla Session (así el token deja de valer aunque se
// reenvíe) y deja constancia en el historial de actividad.
import { NextRequest, NextResponse } from 'next/server';
import { destroySession, getSession } from '@/lib/auth/session';
import { revokeDbSession } from '@/lib/auth/db-session';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { clientIp } from '@/lib/auth/guard';

export async function POST(request: NextRequest) {
  // Leemos la sesión ANTES de borrar la cookie: necesitamos el jti.
  const session = await getSession();
  if (session) {
    const ip = clientIp(request);
    const userAgent = request.headers.get('user-agent') ?? '';
    await revokeDbSession(session.userId, session.jti);
    await logActivity({
      userId: session.userId,
      type: 'logout',
      detail: activityDetail(describeUserAgent(userAgent), ip),
      ip,
      userAgent,
    });
  }
  await destroySession();
  return NextResponse.json({ ok: true });
}
