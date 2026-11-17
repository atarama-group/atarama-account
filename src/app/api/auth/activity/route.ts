// /api/auth/activity — historial de actividad de la cuenta.
//   GET    ?page=&pageSize=  → una página de eventos + total (tarjeta y pestaña)
//   GET    ?export=json      → copia completa descargable (adjunto JSON)
//   DELETE { id }            → borra UN evento propio (jamás uno de auditoría admin)
//   DELETE { all: true }     → borra TODO el historial propio (ídem: las filas
//                              admin:true las gestiona SOLO la retención)
// La escritura de eventos la hace el helper único logActivity(); aquí solo se
// lee, se pagina y se borra. POLÍTICA DE RETENCIÓN: solo se sirven los
// eventos de los ÚLTIMOS 7 DÍAS (el purgado físico lo hace cada entrada con
// purgeOldActivity(), en activity.ts). Cada borrado se registra a sí mismo en
// el log (activity_deleted / activity_purged): limpiar historia nunca es
// invisible.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { logActivity, activityDetail, RETAIN_ACTIVITY_DAYS } from '@/lib/auth/activity';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyStepUp } from '@/lib/stepup';

const LIMIT_LIST = 60; // anti abuso del listado
const LIMIT_DELETE = 30;
const WINDOW_MS = 60 * 1000;
const LIMIT_EXPORT = 5; // la copia completa es pesada: pocas por ventana
const WINDOW_EXPORT = 10 * 60 * 1000;
const DEFAULT_PAGE_SIZE = 10; // "las últimas 10" — tarjeta y pestaña
const MAX_PAGE_SIZE = 50;
const EXPORT_CAP = 5000; // techo de la copia (la retención ya corta a 7 días)

const listSchema = z.object({
  page: z.coerce.number().int().min(1).max(100_000).default(1),
  pageSize: z.coerce.number().int().min(1).max(MAX_PAGE_SIZE).default(DEFAULT_PAGE_SIZE),
});

const deleteSchema = z.union([
  z.object({ id: z.string().min(1).max(64), code: z.string().trim().max(24).optional() }),
  z.object({ all: z.literal(true), code: z.string().trim().max(24).optional() }),
]);

// `admin` viaja a la vista: los eventos de auditoría (staff sobre esta cuenta)
// se muestran pero NO llevan papelera — el borrado propio los excluye abajo.
const SELECT = { id: true, type: true, detail: true, ip: true, createdAt: true, admin: true } as const;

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

  // Política de retención: SOLO los últimos 7 días (purga física en cada
  // entrada; este filtro garantiza que ni un evento vencido se sirva).
  const since = new Date(Date.now() - RETAIN_ACTIVITY_DAYS * 24 * 60 * 60 * 1000);

  // Copia descargable: JSON completo (más reciente primero), como adjunto.
  if (isExport) {
    const events = await db.activityLog.findMany({
      where: { userId, createdAt: { gte: since } },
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

  const where = { userId, createdAt: { gte: since } };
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

  // Step-up: borrar el propio historial es ANTI-FORENSE (quien entra sin permiso
  // borra sus rastros) — con 2FA activada, exige el segundo factor. El borrado
  // igualmente se registra a sí mismo; el código solo añade la cerradura.
  const me = await db.user.findUnique({
    where: { id: userId },
    select: { id: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (me) {
    const stepUp = await verifyStepUp(me, body.code);
    if (!stepUp.ok) return jsonError(403, stepUp.error);
  }

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  const device = activityDetail(describeUserAgent(userAgent), ip);

  if ('all' in body) {
    // v6.6: `admin: false` — las filas de AUDITORÍA de admin (staff suspendió
    // esta cuenta, cambió su rol, aprobó su depósito) NO son del usuario: si
    // se borraran con el historial, el afectado destruiría el control cruzado
    // con un clic. Las gestiona únicamente la retención (365 días).
    const gone = await db.activityLog.deleteMany({ where: { userId, admin: false } });
    await logActivity({
      userId,
      type: 'activity_purged',
      detail: `Eliminaste TODO el historial (${gone.count} ${gone.count === 1 ? 'evento' : 'eventos'}) · ${device}`,
      ip,
      userAgent,
    });
    return NextResponse.json({ deleted: gone.count });
  }

  // deleteMany con userId + admin:false en el where: aunque alguien adivine un
  // id ajeno, la consulta no toca filas de otro usuario; y aunque apunte a una
  // fila de auditoría PROPIA, tampoco la toca (misma regla del borrado total).
  const gone = await db.activityLog.deleteMany({
    where: { id: body.id, userId, admin: false },
  });
  if (gone.count === 0) {
    return jsonError(404, 'Ese evento no existe, no es tuyo o no se puede borrar.');
  }
  await logActivity({
    userId,
    type: 'activity_deleted',
    detail: `Eliminaste un evento del historial · ${device}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ deleted: 1 });
}
