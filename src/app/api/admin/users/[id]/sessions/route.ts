// GET/DELETE /api/admin/users/[id]/sessions — gestiona las sesiones de una
// cuenta desde Admin · Usuarios (se abre desde el modal de edición).
//   GET    → sesiones vivas de ESA cuenta (la más reciente primero, tope 50)
//   DELETE → cierra UNA {sessionId} o TODAS {all:true}
//
// Protección idéntica a la edición: rate limit por IP, sesión activa, rol
// fresco desde la BD (solo owner/admin) y un admin JAMÁS toca a un owner.
// Cada cierre queda en el historial de actividad de la cuenta afectada,
// con el autor si el que cierra no es el dueño.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canEditTarget, canManageUsers } from '@/lib/auth/roles';
import {
  listActiveSessions,
  revokeAllDbSessions,
  revokeDbSession,
} from '@/lib/auth/db-session';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { verifyStepUp } from '@/lib/stepup';

const LIMIT = 20; // anti abuso del listado y del cierre
const WINDOW_MS = 60 * 1000;

const revokeSchema = z
  .object({
    sessionId: z.string().min(10).max(64).optional(),
    all: z.boolean().optional(),
    code: z.string().trim().max(24).optional(), // step-up del actor (2FA)
  })
  .refine((v) => v.all === true || typeof v.sessionId === 'string', {
    message: 'Indica sessionId o all:true',
  });

/** Autorización común de las dos acciones: sesión, rol y objetivo. */
async function authorize(targetId: string) {
  const session = await getSession();
  if (!session) return { error: jsonError(401, 'Sin sesión activa.') } as const;

  const actor = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (!actor) return { error: jsonError(401, 'Sin sesión activa.') } as const;
  if (!canManageUsers(actor.role)) {
    return { error: jsonError(403, 'Solo owner y admin pueden gestionar sesiones.') } as const;
  }

  const target = await db.user.findUnique({
    where: { id: targetId },
    select: { id: true, username: true, role: true },
  });
  if (!target) return { error: jsonError(404, 'Esa cuenta no existe.') } as const;
  if (!canEditTarget(actor.role, target.role)) {
    return { error: jsonError(403, 'No puedes gestionar las sesiones de un owner.') } as const;
  }

  return { session, actor, target } as const;
}

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const blocked = await guardApi(request, 'admin-sessions-list', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const { id } = await params;
  const auth = await authorize(id);
  if ('error' in auth) return auth.error;

  const { sessions, total } = await listActiveSessions(auth.target.id);
  return NextResponse.json({
    total,
    sessions: sessions.map((row) => ({
      id: row.id,
      userAgent: row.userAgent,
      ip: row.ip,
      createdAt: row.createdAt,
      lastSeenAt: row.lastSeenAt,
      // Solo encaja si el actor está gestionando SU PROPIA cuenta desde aquí.
      current: row.id === auth.session.jti,
    })),
  });
}

export async function DELETE(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const blocked = await guardApi(request, 'admin-sessions-revoke', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const { id } = await params;
  const auth = await authorize(id);
  if ('error' in auth) return auth.error;

  const body = await parseBody(request, revokeSchema);
  if (body instanceof NextResponse) return body;

  const { session, actor, target } = auth;

  // Step-up del ACTOR: cerrar sesiones de una cuenta (la tuya u otra) con 2FA
  // activa pide el segundo factor — cortar el acceso es acción sensible.
  const stepUp = await verifyStepUp(actor, body.code);
  if (!stepUp.ok) return jsonError(403, stepUp.error);

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  // Autoría visible en el historial del afectado (si no es él mismo).
  const who = target.id === actor.id ? '' : ` por el staff @${actor.username}`;

  if (body.all) {
    // ¿La sesión ACTUAL del actor estaba entre las que se van a cerrar?
    // (solo posible cuando se auto-gestiona: aviso a la UI para salir.)
    const ownActive = await db.session.findFirst({
      where: { id: session.jti, userId: target.id, revokedAt: null },
      select: { id: true },
    });
    const count = await revokeAllDbSessions(target.id);
    await logActivity({
      admin: true,
      userId: target.id,
      actorId: actor.id,
      type: 'session_revoked',
      detail: `Se cerraron ${count} ${count === 1 ? 'sesión' : 'sesiones'}${who}`,
      ip,
      userAgent,
    });
    return NextResponse.json({ ok: true, closed: count, currentClosed: Boolean(ownActive) });
  }

  const sessionId = body.sessionId as string;
  // Primero la fila viva (para el detalle del dispositivo), luego el cierre.
  const row = await db.session.findFirst({
    where: { id: sessionId, userId: target.id, revokedAt: null },
    select: { id: true, userAgent: true },
  });
  if (!row) return jsonError(404, 'Esa sesión ya no está activa.');

  await revokeDbSession(target.id, sessionId);
  await logActivity({
    admin: true,
    userId: target.id,
    actorId: actor.id,
    type: 'session_revoked',
    detail: `Sesión cerrada${who} (${describeUserAgent(row.userAgent)})`,
    ip,
    userAgent,
  });
  // Aviso de seguridad (v6.9): la sesión la cerró OTRO (el staff) — siempre
  // se avisa por correo si la cuenta tiene correo verificado.
  void notify({
    userId: target.id,
    kind: 'session_revoked_remote',
    detail: describeUserAgent(row.userAgent),
  });
  return NextResponse.json({ ok: true, closed: 1, currentClosed: sessionId === session.jti });
}
