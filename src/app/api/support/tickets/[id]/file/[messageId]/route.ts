// GET /api/support/tickets/:id/file/:messageId — el adjunto de un mensaje de
// la conversación. Sirve BYTES con su MIME real (guardado por magic bytes al
// subir): la conversación (JSON) jamás los transporta.
//
// Permiso: SOLO el dueño del ticket o el staff (owner/admin/support). Para un
// extraño, tanto el id del ticket como el del mensaje devuelven el mismo 404
// sin filtrar cuál falló.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { isAdminRole } from '@/lib/auth/roles';

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string; messageId: string }> },
) {
  // Tope de lectura como en el resto de la app: servir bytes también es una
  // operación que un cliente puede martillear (política «ningún endpoint sin
  // tope», v6.8).
  const blocked = await guardApi(request, 'ticket-file', 60, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const { id, messageId } = await params;

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  const staff = isAdminRole(me?.role);
  if (!staff) {
    const owner = await db.supportTicket.findUnique({
      where: { id },
      select: { userId: true },
    });
    if (!owner || owner.userId !== session.userId) return jsonError(404, 'Adjunto no encontrado.');
  }

  const message = await db.supportMessage.findFirst({
    where: { id: messageId, ticketId: id },
    select: { file: true, fileType: true, fileName: true },
  });
  if (!message || !message.file) return jsonError(404, 'Adjunto no encontrado.');

  return new NextResponse(new Uint8Array(message.file), {
    status: 200,
    headers: {
      'Content-Type': message.fileType ?? 'application/octet-stream',
      // inline SOLO para las fotos: se ven DENTRO de la conversación. Los PDF
      // bajan como attachment (v6.8): un PDF puede llevar JavaScript y un
      // visor de escritorio lo ejecutaría en contexto de documento al abrirlo
      // en pestaña — sobre todo para el staff que revisa la cola.
      'Content-Disposition': `${message.fileType === 'application/pdf' ? 'attachment' : 'inline'}; filename="${(message.fileName ?? 'adjunto').replace(/"/g, '')}"`,
      'Cache-Control': 'private, no-store',
    },
  });
}
