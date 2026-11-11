// Atarama Account — ciclo de vida de las filas de la tabla Session.
// La validación (firma + fila viva) vive en session.ts; aquí solo el CRUD:
// crear al iniciar sesión, revocar (una / las demás) y listar activas.
import { db } from '@/lib/db';

/** Registra la fila de una sesión recién creada (login o registro). */
export async function startDbSession(
  jti: string,
  userId: string,
  ip: string,
  userAgent: string,
): Promise<void> {
  await db.session.create({
    data: { id: jti, userId, ip, userAgent },
  });
}

/** Revoca una sesión concreta. Devuelve true si estaba activa (ya revocada
 *  devuelve false: revocar dos veces es inofensivo e idempotente). */
export async function revokeDbSession(userId: string, jti: string): Promise<boolean> {
  const row = await db.session.findFirst({
    where: { id: jti, userId, revokedAt: null },
    select: { id: true },
  });
  if (!row) return false;

  await db.session.update({ where: { id: jti }, data: { revokedAt: new Date() } });
  return true;
}

/** Revoca todas las sesiones activas del usuario MENOS la indicada (la actual).
 *  Es lo que hace un cambio de contraseña: donde tú sigues, el resto fuera.
 *  Devuelve cuántas sesiones se cerraron. */
export async function revokeOtherDbSessions(userId: string, keepJti: string): Promise<number> {
  const result = await db.session.updateMany({
    where: { userId, id: { not: keepJti }, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return result.count;
}

export interface SessionRow {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: Date;
  lastSeenAt: Date;
}

/** Sesiones activas del usuario, la más reciente primero. */
export async function listActiveSessions(userId: string): Promise<SessionRow[]> {
  const rows = await db.session.findMany({
    where: { userId, revokedAt: null },
    select: { id: true, userAgent: true, ip: true, createdAt: true, lastSeenAt: true },
    orderBy: { createdAt: 'desc' },
  });
  return rows;
}
