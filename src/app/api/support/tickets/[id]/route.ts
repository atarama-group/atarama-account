// Atarama Account — SOPORTE: una conversación concreta del usuario.
//
// GET  /api/support/tickets/:id — el ticket + TODOS sus mensajes (los bytes
//                                 de los adjuntos NO van aquí: se sirven por
//                                 la ruta de archivo, con permiso aparte).
// POST /api/support/tickets/:id — responder: multipart { body, file? }. El
//                                 mensaje es del usuario y el ticket VUELVE a
//                                 «open» (de nuevo en la cola del staff).
//
// Solo el dueño del ticket entra aquí (el staff tiene su propia ruta admin);
// un id ajeno es un 404 que no filtra nada.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError, clientIp, multipartCapped } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import {
  TICKET_BODY_MAX,
  TICKET_FILE_MAX_BYTES,
  TICKET_REPLY_LIMIT,
  sniffSupportMime,
  safeFileName,
  extForMime,
} from '@/lib/support';

const SELECT_TICKET = {
  id: true,
  category: true,
  subject: true,
  status: true,
  createdAt: true,
  updatedAt: true,
  closedAt: true,
  closedBy: true,
} as const;

async function ownTicket(userId: string, id: string) {
  const t = await db.supportTicket.findUnique({ where: { id }, select: { ...SELECT_TICKET, userId: true } });
  if (!t || t.userId !== userId) return null;
  const { userId: _u, ...rest } = t;
  return rest;
}

export async function GET(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  // v6.8: límite de lectura (la conversación carga con TODOS sus mensajes).
  const blocked = await guardApi(request, 'ticket-detail', 60, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const { id } = await params;
  const ticket = await ownTicket(session.userId, id);
  if (!ticket) return jsonError(404, 'Ticket no encontrado.');

  const messages = await db.supportMessage.findMany({
    where: { ticketId: id },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      senderRole: true,
      body: true,
      fileType: true,
      fileName: true,
      createdAt: true,
      // hasFile decide si la UI muestra el chip de descarga; los BYTES jamás
      // viajan en el JSON de la conversación.
      file: true,
    },
  });
  return NextResponse.json({
    ticket,
    messages: messages.map(({ file, ...m }) => ({ ...m, hasFile: file !== null })),
  });
}

export async function POST(request: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const blocked = await guardApi(request, 'support-reply', TICKET_REPLY_LIMIT, 5 * 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const { id } = await params;
  const ticket = await ownTicket(session.userId, id);
  if (!ticket) return jsonError(404, 'Ticket no encontrado.');
  if (ticket.status === 'closed') {
    return jsonError(400, 'El ticket ya está finalizado. Abre uno nuevo si el problema vuelve.');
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
    return jsonError(400, 'Escribe tu respuesta o adjunta un archivo.');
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
          senderId: session.userId,
          senderRole: 'user',
          body,
          file: file.bytes,
          fileType: file.mime,
          fileName: file.name,
        }
      : { ticketId: id, senderId: session.userId, senderRole: 'user', body },
  });
  // El usuario habló último → vuelve a «open»: la cola del staff lo ve pendiente.
  await db.supportTicket.update({ where: { id }, data: { status: 'open' } });
  await logActivity({
    userId: session.userId,
    type: 'ticket_reply',
    detail: `Respondiste al soporte en «${ticket.subject}»`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  return NextResponse.json({ ok: true });
}
