// GET /api/admin/auditoria — el libro de ACCIONES DE ADMIN (v6.5, filtros v6.6).
//
// Lista los eventos de actividad marcados admin:true: exactamente las
// mutaciones hechas por el staff desde Admin (cambios de rol, suspensiones,
// sesiones cerradas por el staff, configuración de email/pagos, envíos,
// revisiones de depósitos, registro de apps, respuestas del libro y cierre de
// tickets). Los eventos del usuario sobre SU propia cuenta (cambiar su
// contraseña, revocar su sesión) quedan fuera aunque los ejecute alguien con
// rol de staff: la auditoría registra QUIÉN hizo QUÉ A OTRO, no la vida
// privada del staff.
//
// FILTROS (v6.6, todos opcionales y combinables, por query string):
//   tipo    — tipo exacto de evento; debe existir en ACTIVITY_TYPES.
//   actor   — username del STAFF que ejecutó (resuelto a id; username
//             desconocido → resultado vacío, no error: no confirma cuentas).
//   cuenta  — username de la cuenta AFECTADA (filas donde el target de la
//             vista es esa cuenta: actorId ≠ userId excluye auto-acciones).
//   q       — texto libre dentro del detalle (contiene, sin mayúsculas).
//   desde / hasta — rango de fechas YYYY-MM-DD (desde inclusivo, hasta
//             inclusivo; límites en UTC, el servidor corre en UTC).
//   formato — formato=csv descarga el MISMO listado filtrado como CSV
//             (RFC 4180, BOM UTF-8 para Excel).
//
// Solo staff (owner/admin/support) con rol fresco leído de la BD, como las
// demás rutas Admin. Retención DIFERENCIADA (v6.6): estas filas viven 365
// días — es el registro de control cruzado sobre dinero y cuentas, su valor
// es el histórico (ver activity.ts; el historial íntimo del usuario sigue en
// 7 días). El actor se une por userId: si la cuenta fue borrada, el evento
// queda con actor vacío (el detalle sigue siendo legible).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import type { Prisma } from '@prisma/client';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { isAdminRole } from '@/lib/auth/roles';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { ACTIVITY_TYPES } from '@/lib/auth/activity';

const LIMIT = 60; // anti abuso del listado (y del CSV: mismo bucket)
const WINDOW_MS = 60 * 1000;
const TAKE = 150; // las últimas 150 acciones admin

const filtroSchema = z.object({
  tipo: z.string().max(64).optional(),
  actor: z.string().max(64).optional(),
  cuenta: z.string().max(64).optional(),
  q: z.string().trim().max(100).optional(),
  desde: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').optional(),
  hasta: z.string().regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha inválida').optional(),
  formato: z.enum(['csv']).optional(),
});

/** Columna CSV escapada según RFC 4180 (comillas dobles si trae , " o salto). */
function csvField(value: string): string {
  return /[",\n\r]/.test(value) ? `"${value.replaceAll('"', '""')}"` : value;
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-auditoria', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  // Autoridad real: rol fresco desde la BD, no desde el token ni el cliente.
  const me = await db.user.findUnique({ where: { id: session.userId }, select: { role: true } });
  if (!me || !isAdminRole(me.role)) {
    return jsonError(403, 'No tienes acceso al panel de administración.');
  }

  const parsed = filtroSchema.safeParse(
    Object.fromEntries(
      [...request.nextUrl.searchParams.entries()].filter(([, v]) => v !== ''),
    ),
  );
  if (!parsed.success) return jsonError(400, 'Filtros inválidos.');
  const { tipo, actor, cuenta, q, desde, hasta, formato } = parsed.data;

  if (tipo && !(ACTIVITY_TYPES as readonly string[]).includes(tipo)) {
    return jsonError(400, 'Tipo de evento desconocido.');
  }

  const where: Prisma.ActivityLogWhereInput = { admin: true };
  if (tipo) where.type = tipo;
  if (q) where.detail = { contains: q, mode: 'insensitive' };
  if (desde || hasta) {
    where.createdAt = {
      ...(desde ? { gte: new Date(`${desde}T00:00:00.000Z`) } : {}),
      ...(hasta ? { lte: new Date(`${hasta}T23:59:59.999Z`) } : {}),
    };
  }

  // actor / cuenta: username → id (una consulta cada uno). Un username que no
  // existe devuelve listado VACÍO: igual que el login, la ruta no confirma
  // qué cuentas existen.
  if (actor) {
    const u = await db.user.findUnique({ where: { username: actor }, select: { id: true } });
    if (!u) {
      return formato === 'csv' ? csvResponse([]) : NextResponse.json({ events: [] });
    }
    // Actor es (actorId ?? userId): coincide si lo ejecutó como staff sobre
    // otra cuenta (actorId = id) o en una auto-acción propia (actorId null y
    // userId = id, p. ej. configurar el email). El OR es la condición completa:
    // un actorId fijo además excluiría justamente esas auto-acciones.
    where.OR = [{ actorId: u.id }, { AND: [{ actorId: null }, { userId: u.id }] }];
  }
  if (cuenta) {
    const u = await db.user.findUnique({ where: { username: cuenta }, select: { id: true } });
    if (!u) {
      return formato === 'csv' ? csvResponse([]) : NextResponse.json({ events: [] });
    }
    // target de la vista: userId cuando DIFIERE del actor (actorId distinto)
    where.AND = [
      ...(Array.isArray(where.AND) ? where.AND : []),
      { userId: u.id },
      { NOT: { OR: [{ actorId: null }, { actorId: u.id }] } },
    ];
  }

  // ActivityLog no tiene relación declarada con User (userId es String?): el
  // actor se resuelve en una SEGUNDA consulta por lotes — una sola query para
  // todos los eventos, sin N+1.
  const events = await db.activityLog.findMany({
    where,
    orderBy: { createdAt: 'desc' },
    take: TAKE,
    select: {
      id: true,
      type: true,
      detail: true,
      ip: true,
      createdAt: true,
      userId: true,
      actorId: true,
    },
  });
  // Dos lotes de nombres: el STAFF que ejecutó (actorId, o userId si no hay
  // actorId aparte) y la CUENTA AFECTADA (userId) cuando es distinta.
  const actorIds = [
    ...new Set(
      events.map((e) => e.actorId ?? e.userId).filter((v): v is string => !!v),
    ),
  ];
  const targetIds = [...new Set(events.map((e) => e.userId).filter((v): v is string => !!v))];
  const names = await db.user.findMany({
    where: { id: { in: [...new Set([...actorIds, ...targetIds])] } },
    select: { id: true, username: true },
  });
  const nameOf = new Map(names.map((a) => [a.id, a.username]));

  const rows: AuditRow[] = events.map((e) => {
    const actor = e.actorId ?? e.userId;
    return {
      id: e.id,
      type: e.type,
      detail: e.detail,
      ip: e.ip,
      // ISO explícito: el JSON serializa la Date igual, y el CSV ya la tiene lista.
      createdAt: e.createdAt.toISOString(),
      actor: actor ? (nameOf.get(actor) ?? '') : '',
      target: e.userId && e.userId !== actor ? (nameOf.get(e.userId) ?? '') : '',
    };
  });

  if (formato === 'csv') return csvResponse(rows);

  return NextResponse.json({ events: rows });
}

/** Una fila de auditoría, tal como viaja al JSON de la vista y al CSV. */
interface AuditRow {
  id: string;
  type: string;
  detail: string;
  ip: string;
  createdAt: string;
  actor: string;
  target: string;
}

/** El listado filtrado como CSV adjunto: la MISMA vista, portable a Excel. */
function csvResponse(rows: AuditRow[]): NextResponse {
  const HEADER = ['Fecha', 'Hecho por', 'Cuenta afectada', 'Acción', 'Tipo', 'Detalle', 'IP'];
  const lines = [
    HEADER.map(csvField).join(','),
    ...rows.map((r) =>
      [
        r.createdAt,
        r.actor || '—',
        r.target || '—',
        ETIQUETA[r.type] ?? r.type,
        r.type,
        r.detail || '—',
        r.ip || '—',
      ]
        .map(csvField)
        .join(','),
    ),
  ];
  const dia = new Date().toISOString().slice(0, 10);
  // BOM UTF-8: Excel de Windows reconoce el acento sin importar el locale.
  const body = '\uFEFF' + lines.join('\r\n') + '\r\n';
  return new NextResponse(body, {
    headers: {
      'Content-Type': 'text/csv; charset=utf-8',
      'Content-Disposition': `attachment; filename="auditoria-admin-${dia}.csv"`,
    },
  });
}

// Etiquetas legibles para la columna "Acción" del CSV (las mismas de la vista:
// los tipos sin etiqueta se muestran tal cual).
const ETIQUETA: Record<string, string> = {
  role_changed: 'Cambio de rol',
  account_suspended: 'Cuenta suspendida',
  account_unsuspended: 'Cuenta reactivada',
  session_revoked: 'Sesión cerrada (staff)',
  email_config: 'Configuración de email',
  email_key: 'Clave de envío',
  email_send: 'Envío de correo',
  oidc_app: 'App hermana',
  payment_config: 'Configuración de pagos',
  payment_create: 'Enlace de pago',
  credit_deposit: 'Revisión de depósito',
  reclamacion_respondida: 'Reclamación respondida',
  ticket_reply: 'Respuesta de soporte',
  ticket_closed: 'Ticket finalizado',
};
