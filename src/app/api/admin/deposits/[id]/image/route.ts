// GET /api/admin/deposits/[id]/image — la FOTO del comprobante, en bytes
// puros desde la BD. SOLO owner y admin (material de auditoría): un usuario
// normal ni siquiera con el enlace puede ver el comprobante de otro. Cache
// privada y no-store: la foto no debe quedar en ningún proxy.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { canManageUsers } from '@/lib/auth/roles';

const LIMIT = 120;
const WINDOW_MS = 60 * 1000;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const blocked = await guardApi(request, 'admin-deposit-image', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const actor = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  if (!actor) return jsonError(401, 'Sin sesión activa.');
  if (!canManageUsers(actor.role)) {
    return jsonError(403, 'Solo owner y admin ven los comprobantes.');
  }

  const { id } = await params;
  const ticket = await db.depositTicket.findUnique({
    where: { id },
    select: { image: true, mimeType: true },
  });
  if (!ticket) return jsonError(404, 'Ese comprobante no existe.');

  return new NextResponse(new Uint8Array(ticket.image), {
    headers: {
      'Content-Type': ticket.mimeType,
      'Cache-Control': 'private, no-store',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}
