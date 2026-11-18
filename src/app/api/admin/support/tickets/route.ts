// GET /api/admin/support/tickets?status= — la COLA de soporte para el staff
// (owner/admin/support). Devuelve todos los tickets con el username de su
// dueño, el número de mensajes y un filtro opcional por estado:
//   open     = esperan que el soporte conteste
//   answered = el soporte ya contestó (esperan al usuario)
//   closed   = finalizados
// Sin filtro = los más recientemente activos primero (tope 200: la cola real
// de un grupo pequeño nunca llega ahí, y el filtro es la salida natural).
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { isAdminRole } from '@/lib/auth/roles';
import { isTicketStatus } from '@/lib/support';

export async function GET(request: NextRequest) {
  // v6.8: la cola del staff estaba sin límite (solo las respuestas lo tenían).
  const blocked = await guardApi(request, 'admin-tickets-list', 60, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  if (!isAdminRole(me?.role)) return jsonError(403, 'Solo el staff entra a la cola de soporte.');

  const status = request.nextUrl.searchParams.get('status') ?? '';
  const where = isTicketStatus(status) ? { status } : {};

  const tickets = await db.supportTicket.findMany({
    where,
    orderBy: { updatedAt: 'desc' },
    take: 200,
    select: {
      id: true,
      userId: true,
      category: true,
      subject: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      closedAt: true,
      closedBy: true,
    },
  });

  const userIds = [...new Set(tickets.map((t) => t.userId))];
  const users = await db.user.findMany({
    where: { id: { in: userIds } },
    select: { id: true, username: true },
  });
  const nameOf = new Map(users.map((u) => [u.id, u.username]));
  const counts = await db.supportMessage.groupBy({
    by: ['ticketId'],
    where: { ticketId: { in: tickets.map((t) => t.id) } },
    _count: { _all: true },
  });
  const msgsOf = new Map(counts.map((c) => [c.ticketId, c._count._all]));

  return NextResponse.json({
    tickets: tickets.map((t) => ({
      ...t,
      username: nameOf.get(t.userId) ?? '(cuenta eliminada)',
      messages: msgsOf.get(t.id) ?? 0,
    })),
  });
}
