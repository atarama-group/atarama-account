// Atarama Account — SOPORTE STAFF: una conversación concreta.
//
// GET  /api/admin/support/tickets/:id — ticket + mensajes + username del
//                                       dueño (para pintar quién abrió).
// POST /api/admin/support/tickets/:id — responder: multipart { body, file? }.
//                                       El mensaje es del STAFF y el ticket
//                                       pasa a «answered» (espera al usuario).
//                                       El historial del USUARIO recibe el
//                                       testigo «el soporte respondió…».
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError, clientIp, multipartCapped } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { isAdminRole } from '@/lib/auth/roles';
import {
  TICKET_BODY_MAX,
  TICKET_FILE_MAX_BYTES,
  TICKET_REPLY_LIMIT,
  sniffSupportMime,
  safeFileName,
  extForMime,
} from '@/lib/support';

async function requireStaff() {
  const session = await getSession();
  if (!session) return { error: jsonError(401, 'Sin sesión activa.') as NextResponse, session: null };
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true },
  });
  if (!me || !isAdminRole(me.role)) {
    return { error: jsonError(403, 'Solo el staff entra al soporte.') as NextResponse, session: null };
  }
  return { error: null, me };
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // v6.8: límite de lectura en la conversación del staff.
  const blocked = await guardApi(request, 'admin-ticket-detail', 60, 60 * 1000);
  if (blocked) return blocked;
  const { error, me } = await requireStaff();
  if (error || !me) return error;
  const { id } = await params;

  const ticket = await db.supportTicket.findUnique({
    where: { id },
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
  if (!ticket) return jsonError(404, 'Ticket no encontrado.');
  const owner = await db.user.findUnique({
    where: { id: ticket.userId },
    select: { username: true },
  });

  const messages = await db.supportMessage.findMany({
    where: { ticketId: id },
    orderBy: { createdAt: 'asc' },
    select: { id: true, senderRole: true, body: true, fileType: true, fileName: true, createdAt: true, file: true },
  });
  return NextResponse.json({
    ticket: { ...ticket, username: owner?.username ?? '(cuenta eliminada)' },
    messages: messages.map(({ file, ...m }) => ({ ...m, hasFile: file !== null })),
  });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const { error, me } = await requireStaff();
  if (error || !me) return error;
  const blocked = await guardApi(request, 'support-staff-reply', TICKET_REPLY_LIMIT, 5 * 60 * 1000);
  if (blocked) return blocked;
  const { id } = await params;

  const ticket = await db.supportTicket.findUnique({
    where: { id },
    select: { id: true, userId: true, status: true, subject: true },
  });
  if (!ticket) return jsonError(404, 'Ticket no encontrado.');
  if (ticket.status === 'closed') {
    return jsonError(400, 'El ticket está finalizado: no admite más mensajes.');
  }

  // Tope del cuerpo ANTES de parsear: formData() bufferea todo en memoria y
  // un chunked sin content-length lo haría por gusto (auto-DoS barato).
  if (!multipartCapped(request, TICKET_FILE_MAX_BYTES + TICKET_BODY_MAX + 10_000)) {
    return jsonError(413, 'El adjunto supera el máximo de 5 MB.');
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, 'Formato inválido.');
  }
  const body = String(form.get('body') ?? '').trim();
  if (body.length === 0 && !form.get('file')) {
    return jsonError(400, 'Escribe la respuesta o adjunta un archivo.');
  }
  if (body.length > TICKET_BODY_MAX) {
    return jsonError(400, `El mensaje no puede pasar de ${TICKET_BODY_MAX} caracteres.`);
  }

  let file: { bytes: Buffer<ArrayBuffer>; mime: string; name: string } | null = null;
  const raw = form.get('file');
  if (raw && typeof raw !== 'string') {
    const buf = Buffer.from(await raw.arrayBuffer());
    if (buf.length > 0) {
      if (buf.length > TICKET_FILE_MAX_BYTES) {
        return jsonError(400, 'El adjunto no puede pesar más de 5 MB.');
      }
      const mime = sniffSupportMime(buf);
      if (!mime) {
        return jsonError(400, 'Adjunto no válido: solo fotos (JPG, PNG, WEBP) o PDF.');
      }
      const name = safeFileName(raw.name) || `adjunto.${extForMime(mime)}`;
      file = { bytes: buf, mime, name };
    }
  }

  await db.supportMessage.create({
    data: file
      ? {
          ticketId: id,
          senderId: me.id,
          senderRole: 'staff',
          body,
          file: file.bytes,
          fileType: file.mime,
          fileName: file.name,
        }
      : { ticketId: id, senderId: me.id, senderRole: 'staff', body },
  });
  // El staff habló último → «answered»: el usuario ve la pelota en su cancha.
  await db.supportTicket.update({ where: { id }, data: { status: 'answered' } });
  await logActivity({
    admin: true,
    userId: ticket.userId,
    actorId: me.id,
    type: 'ticket_reply',
    detail: `El soporte respondió tu ticket «${ticket.subject}»`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  // Notificación de soporte (v6.9): respeta User.notifySupport y el opt-out.
  void notify({ userId: ticket.userId, kind: 'staff_replied', detail: ticket.subject });
  return NextResponse.json({ ok: true });
}
