// POST /api/admin/support/tickets/:id/close — el staff da por finalizado un
// ticket. El historial del USUARIO recibe el testigo (sabe que se cerró y por
// quién); el del staff registra la acción como ticket_closed del propio staff.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { isAdminRole } from '@/lib/auth/roles';

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const blocked = await guardApi(request, 'support-staff-close', 20, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true },
  });
  if (!me || !isAdminRole(me.role)) return jsonError(403, 'Solo el staff cierra tickets.');
  const { id } = await params;

  const ticket = await db.supportTicket.findUnique({
    where: { id },
    select: { id: true, userId: true, status: true, subject: true },
  });
  if (!ticket) return jsonError(404, 'Ticket no encontrado.');
  if (ticket.status === 'closed') return jsonError(400, 'El ticket ya está finalizado.');

  await db.supportTicket.update({
    where: { id },
    data: { status: 'closed', closedAt: new Date(), closedBy: me.username },
  });
  await logActivity({
    admin: true,
    userId: ticket.userId,
    actorId: me.id,
    type: 'ticket_closed',
    detail: `El soporte (${me.username}) dio por finalizado tu ticket «${ticket.subject}»`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  // Notificación de soporte (v6.9): respeta User.notifySupport y el opt-out.
  void notify({ userId: ticket.userId, kind: 'ticket_closed_by_staff', detail: ticket.subject });
  await logActivity({
    admin: true,
    userId: me.id,
    type: 'ticket_closed',
    detail: `Cerraste el ticket «${ticket.subject}»`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  return NextResponse.json({ ok: true });
}
