// GET /api/admin/auditoria — el libro de ACCIONES DE ADMIN (v6.5).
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
// Solo staff (owner/admin/support) con rol fresco leído de la BD, como las
// demás rutas Admin. Misma política de retención que todo ActivityLog: los
// últimos 7 días (privacidad: IP y user-agent son datos personales — ver
// activity.ts). El actor se une por userId: si la cuenta fue borrada, el
// evento queda con actor vacío (el detalle sigue siendo legible).
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { isAdminRole } from '@/lib/auth/roles';
import { guardApi, jsonError } from '@/lib/auth/guard';

const LIMIT = 60; // anti abuso del listado
const WINDOW_MS = 60 * 1000;
const TAKE = 150; // las últimas 150 acciones admin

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

  // ActivityLog no tiene relación declarada con User (userId es String?): el
  // actor se resuelve en una SEGUNDA consulta por lotes — una sola query para
  // todos los eventos, sin N+1.
  const events = await db.activityLog.findMany({
    where: { admin: true },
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

  return NextResponse.json({
    events: events.map((e) => {
      const actor = e.actorId ?? e.userId;
      return {
        id: e.id,
        type: e.type,
        detail: e.detail,
        ip: e.ip,
        createdAt: e.createdAt,
        actor: actor ? (nameOf.get(actor) ?? '') : '',
        target: e.userId && e.userId !== actor ? (nameOf.get(e.userId) ?? '') : '',
      };
    }),
  });
}
