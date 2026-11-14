// GET /api/admin/users — listado paginado de cuentas (sección Admin).
// Solo el staff (owner/admin/support): el rol se comprueba en BD con el userId
// de la cookie, nunca con datos del cliente. Orden fijo: createdAt desc
// (la cuenta más nueva primero). Paginación: page (1-based) + pageSize
// (20 por defecto, 50 máximo).
//
// Cada fila trae SOLO lo que la tabla muestra (usuario, última conexión,
// creación) más lo mínimo para decidir la UI: email, suspendedAt (badge
// "Suspendida") y canEdit (si el que mira puede editar esa fila: owner/admin
// sí, admin jamás a un owner). Las sesiones activas no vienen aquí: se cargan
// vivas al abrir el modal de sesiones de cada cuenta.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canEditTarget, isAdminRole } from '@/lib/auth/roles';
import { guardApi, jsonError } from '@/lib/auth/guard';

const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 50;
const LIMIT = 30; // anti abuso del listado
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-users', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  // Autoridad real: rol fresco desde la BD, no desde el token ni el cliente.
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  if (!me || !isAdminRole(me.role)) {
    return jsonError(403, 'No tienes acceso al panel de administración.');
  }

  const params = request.nextUrl.searchParams;
  const rawPage = Number(params.get('page') ?? '1');
  const rawPageSize = Number(params.get('pageSize') ?? `${DEFAULT_PAGE_SIZE}`);
  if (!Number.isInteger(rawPage) || rawPage < 1) {
    return jsonError(400, 'Página inválida.');
  }
  const pageSize = Math.min(
    Number.isInteger(rawPageSize) && rawPageSize >= 1 ? rawPageSize : DEFAULT_PAGE_SIZE,
    MAX_PAGE_SIZE,
  );
  const page = rawPage;

  const total = await db.user.count();
  const users = await db.user.findMany({
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * pageSize,
    take: pageSize,
    select: {
      id: true,
      username: true,
      role: true,
      email: true,
      lastLoginAt: true,
      createdAt: true,
      suspendedAt: true,
    },
  });
  // Saldos de créditos en una segunda consulta (CreditAccount no cuelga de
  // User como relación de Prisma): mapa userId → céntimos, 0 si no hay cuenta.
  const balances = await db.creditAccount.findMany({
    where: { userId: { in: users.map((u) => u.id) } },
    select: { userId: true, balanceCents: true },
  });
  const balanceOf = new Map(balances.map((b) => [b.userId, b.balanceCents]));

  return NextResponse.json({
    total,
    page,
    pageSize,
    pages: Math.max(1, Math.ceil(total / pageSize)),
    users: users.map((u) => ({
      id: u.id,
      username: u.username,
      role: u.role,
      email: u.email,
      lastLoginAt: u.lastLoginAt,
      createdAt: u.createdAt,
      suspendedAt: u.suspendedAt,
      balanceCents: balanceOf.get(u.id) ?? 0,
      canEdit: canEditTarget(me.role, u.role),
    })),
  });
}
