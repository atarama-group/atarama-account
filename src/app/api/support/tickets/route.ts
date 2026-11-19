// Atarama Account — SOPORTE: la cola de tickets del usuario.
//
// GET  /api/support/tickets — MIS tickets (los más activos primero).
// POST /api/support/tickets — crear ticket: multipart { category, body,
//                              file? }. El asunto viene de la LISTA
//                              predeterminada (src/lib/support.ts): no hay
//                              asunto libre, así la cola del staff llega
//                              clasificada. Adjunto opcional (JPG/PNG/WEBP/PDF
//                              por magic bytes, ≤ 5 MB). El primer mensaje de
//                              la conversación es la descripción.
//
// Defensas: sesión, rate-limit por IP (5 creaciones/hora), cap de tickets
// abiertos por usuario (5: la cola no se satura) y validación estricta del
// cuerpo. Cada paso queda en el historial de actividad del propio usuario.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError, clientIp, multipartCapped } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import {
  TICKET_CATEGORIES,
  TICKET_BODY_MAX,
  TICKET_FILE_MAX_BYTES,
  TICKET_MAX_OPEN,
  TICKET_CREATE_LIMIT,
  isTicketCategory,
  categoryLabel,
  sniffSupportMime,
  safeFileName,
  extForMime,
} from '@/lib/support';

export async function GET(request: NextRequest) {
  // v6.8: la cola del usuario estaba sin límite (solo el POST lo tenía) — una
  // sesión válida podía martillear la lista sin llegar a 429.
  const blocked = await guardApi(request, 'tickets-list', 60, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const tickets = await db.supportTicket.findMany({
    where: { userId: session.userId },
    orderBy: { updatedAt: 'desc' },
    select: { id: true, category: true, subject: true, status: true, createdAt: true, updatedAt: true },
  });
  const ids = tickets.map((t) => t.id);
  const counts = ids.length
    ? await db.supportMessage.groupBy({
        by: ['ticketId'],
        where: { ticketId: { in: ids } },
        _count: { _all: true },
      })
    : [];
  const byTicket = new Map(counts.map((c) => [c.ticketId, c._count._all]));

  return NextResponse.json({
    tickets: tickets.map((t) => ({ ...t, messages: byTicket.get(t.id) ?? 1 })),
  });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'support-create', TICKET_CREATE_LIMIT, 60 * 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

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
  const category = String(form.get('category') ?? '').trim();
  const body = String(form.get('body') ?? '').trim();
  if (!isTicketCategory(category)) return jsonError(400, 'Elige un asunto de la lista.');
  if (body.length === 0) return jsonError(400, 'Escribe la descripción de tu caso.');
  if (body.length > TICKET_BODY_MAX) {
    return jsonError(400, `La descripción no puede pasar de ${TICKET_BODY_MAX} caracteres.`);
  }

  const openCount = await db.supportTicket.count({
    where: { userId: session.userId, status: { in: ['open', 'answered'] } },
  });
  if (openCount >= TICKET_MAX_OPEN) {
    return jsonError(
      400,
      `Ya tienes ${TICKET_MAX_OPEN} tickets abiertos. Espera una respuesta o ciérralos antes de abrir otro.`,
    );
  }

  // Adjunto opcional: bytes reales validados por magic bytes.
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

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');

  const ticket = await db.supportTicket.create({
    data: { userId: session.userId, category, subject: categoryLabel(category) },
  });
  await db.supportMessage.create({
    data: file
      ? {
          ticketId: ticket.id,
          senderId: session.userId,
          senderRole: 'user',
          body,
          file: file.bytes,
          fileType: file.mime,
          fileName: file.name,
        }
      : { ticketId: ticket.id, senderId: session.userId, senderRole: 'user', body },
  });
  await logActivity({
    userId: session.userId,
    type: 'ticket_created',
    detail: `Abriste un ticket de soporte: «${ticket.subject}»`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });

  return NextResponse.json({ ok: true, id: ticket.id }, { status: 201 });
}
