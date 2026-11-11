// /api/auth/activity — historial de actividad de la cuenta.
//   GET    ?page=&pageSize=  → una página de eventos + total (tarjeta y pestaña)
//   GET    ?export=json      → copia completa descargable (adjunto JSON)
//   DELETE { id }            → borra UN evento propio
//   DELETE { all: true }     → borra TODO el historial propio
// La escritura de eventos la hace el helper único logActivity(); aquí solo se
// lee, se pagina y se borra. Cada borrado se registra a sí mismo en el log
// (activity_deleted / activity_purged): limpiar historia nunca es invisible.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';

const LIMIT_LIST = 60; // anti abuso del listado
const LIMIT_DELETE = 30;
const WINDOW_MS = 60 * 1000;
const LIMIT_EXPORT = 5; // la copia completa es pesada: pocas por ventana
const WINDOW_EXPORT = 10 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 10; // "las últimas 10" — tarjeta y pestaña
const MAX_PAGE_SIZE = 50;
const EXPORT_CAP = 5000; // techo de la copia (la retención ya corta a 90 días)

const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

const deleteSchema = z.union([
  z.object({ id: z.string().min(1).max(64) }),
  z.object({ all: z.literal(true) }),
]);

const SELECT = { id: true, type: true, detail: true, ip: true, createdAt: true } as const;

export async function GET(request: NextRequest) {
  const { searchParams } = new URL(request.url);
  const isExport = searchParams.get('export') === 'json';

  const blocked = await guardApi(
    request,
    isExport ? 'activity-export' : 'activity-list',
    isExport ? LIMIT_EXPORT : LIMIT_LIST,
    isExport ? WINDOW_EXPORT : WINDOW_MS,
  );
  if (blocked) return blocked;

  const userId = await getSessionUserId();
  if (!userId) return jsonError(401, 'Sin sesión activa.');

  // Copia descargable: JSON completo (más reciente primero), como adjunto.
  if (isExport) {
    const events = await db.activityLog.findMany({
      where: { userId },
      select: { ...SELECT, userAgent: true },
      orderBy: { createdAt: 'desc' },
      take: EXPORT_CAP,
    });
    const body = JSON.stringify(
      { exportado: new Date().toISOString(), total: events.length, eventos: events },
      null,
      2,
    );
    const dia = new Date().toISOString().slice(0, 10);
    return new NextResponse(body, {
      headers: {
        'Content-Type': 'application/json; charset=utf-8',
        'Content-Disposition': `attachment; filename="atarama-historial-${dia}.json"`,
      },
    });
  }

  // Listado paginado. La tarjeta pide pageSize=10 sin page; la pestaña pagina.
  const parsed = listSchema.safeParse({
    page: searchParams.get('page') ?? undefined,
    pageSize: searchParams.get('pageSize') ?? undefined,
  });
  if (!parsed.success) return jsonError(400, 'Parámetros de paginación inválidos.');
  const { page, pageSize } = parsed.data;

  const where = { userId };
  const total = await db.activityLog.count({ where });
  const events = await db.activityLog.findMany({
    where,
    select: SELECT,
    orderBy: { createdAt: 'desc' },
    skip: (page - 1) * pageSize,
    take: pageSize,
  });

  return NextResponse.json({ events, total, page, pageSize });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'activity-delete', LIMIT_DELETE, WINDOW_MS);
  if (blocked) return blocked;

  const userId = await getSessionUserId();
  if (!userId) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, deleteSchema);
  if (body instanceof NextResponse) return body;

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const device = activityDetail(describeUserAgent(userAgent), ip);

  if ('all' in body) {
    const gone = await db.activityLog.deleteMany({ where: { userId } });
    await logActivity({
      userId,
      type: 'activity_purged',
      detail: `Eliminaste TODO el historial (${gone.count} ${gone.count === 1 ? 'evento' : 'eventos'}) · ${device}`,
      ip,
      userAgent,
    });
    return NextResponse.json({ deleted: gone.count });
  }

  // deleteMany con userId en el where: aunque alguien adivine un id ajeno,
  // la consulta no toca filas de otro usuario.
  const gone = await db.activityLog.deleteMany({ where: { id: body.id, userId } });
  if (gone.count === 0) return jsonError(404, 'Ese evento no existe o no es tuyo.');
  await logActivity({
    userId,
    type: 'activity_deleted',
    detail: `Eliminaste un evento del historial · ${device}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ deleted: 1 });
}
