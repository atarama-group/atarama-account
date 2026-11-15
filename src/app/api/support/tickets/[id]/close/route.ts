// POST /api/support/tickets/:id/close — el usuario da su ticket por
// finalizado. Un ticket cerrado no admite más mensajes (ni del usuario ni del
// staff): si el problema vuelve, se abre uno nuevo con la cola limpia.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const blocked = await guardApi(request, 'support-close', 10, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const { id } = await params;

  const ticket = await db.supportTicket.findUnique({
    where: { id },
    select: { id: true, userId: true, status: true, subject: true },
  });
  if (!ticket || ticket.userId !== session.userId) return jsonError(404, 'Ticket no encontrado.');
  if (ticket.status === 'closed') return jsonError(400, 'El ticket ya está finalizado.');

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true },
  });
  await db.supportTicket.update({
    where: { id },
    data: { status: 'closed', closedAt: new Date(), closedBy: me?.username ?? '' },
  });
  await logActivity({
    userId: session.userId,
    type: 'ticket_closed',
    detail: `Cerraste tu ticket «${ticket.subject}»`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  return NextResponse.json({ ok: true });
}
