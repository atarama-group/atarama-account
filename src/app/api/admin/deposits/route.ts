// GET /api/admin/deposits — la cola de revisión de comprobantes externos
// (Yape/Plin). SOLO owner y admin: la foto de un comprobante es material de
// auditoría ( quién envió, cuánto dice que envió ). Devuelve los pendientes
// (los que hay que mirar) y los últimos revisados, con los datos de la cuenta
// detrás de cada uno. Sin fotos: la imagen se sirve por su propio endpoint.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { canManageUsers } from '@/lib/auth/roles';

const LIMIT = 120; // margen para revisar en serie desde el panel
const WINDOW_MS = 60 * 1000;
const REVIEWED_PAGE = 50;

const ticketSelect = {
  id: true,
  userId: true,
  description: true,
  status: true,
  amountCents: true,
  reviewedBy: true,
  reviewedAt: true,
  createdAt: true,
} as const;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-deposit-list', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const actor = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  if (!actor) return jsonError(401, 'Sin sesión activa.');
  if (!canManageUsers(actor.role)) {
    return jsonError(403, 'Solo owner y admin revisan comprobantes.');
  }

  const [pending, reviewed, counts] = await Promise.all([
    db.depositTicket.findMany({
      where: { status: 'pending' },
      orderBy: { createdAt: 'asc' }, // primero el que más espera
      take: 100,
      select: ticketSelect,
    }),
    db.depositTicket.findMany({
      where: { status: { not: 'pending' } },
      orderBy: { reviewedAt: 'desc' },
      take: REVIEWED_PAGE,
      select: ticketSelect,
    }),
    db.depositTicket.groupBy({ by: ['status'], _count: { _all: true } }),
  ]);

  // DepositTicket no cuelga de User como relación de Prisma: mapa userId →
  // cuenta (igual que los saldos en Admin · Usuarios).
  const ids = [...new Set([...pending, ...reviewed].map((t) => t.userId))];
  const users = await db.user.findMany({
    where: { id: { in: ids } },
    select: { id: true, username: true, role: true, email: true },
  });
  const userOf = new Map(users.map((u) => [u.id, u]));

  const count = (s: string) => counts.find((c) => c.status === s)?._count._all ?? 0;
  const decorate = (t: (typeof pending)[number]) => ({
    id: t.id,
    description: t.description,
    status: t.status,
    amountCents: t.amountCents,
    reviewedBy: t.reviewedBy,
    reviewedAt: t.reviewedAt,
    createdAt: t.createdAt,
    username: userOf.get(t.userId)?.username ?? '(cuenta eliminada)',
    role: userOf.get(t.userId)?.role ?? 'user',
    email: userOf.get(t.userId)?.email ?? null,
  });

  return NextResponse.json({
    counts: { pending: count('pending'), accepted: count('accepted'), rejected: count('rejected') },
    pending: pending.map(decorate),
    reviewed: reviewed.map(decorate),
  });
}
