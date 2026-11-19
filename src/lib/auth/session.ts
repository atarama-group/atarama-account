// Atarama Account — sesión JWT firmada, guardada en cookie httpOnly.
// El JWT lleva además un jti (ID de sesión): la sesión solo vale si existe una
// fila viva en la tabla Session (db-session.ts). Así "cerrar sesión en otro
// dispositivo" o cambiar la contraseña invalida tokens ya firmados.
import { SignJWT, jwtVerify } from 'jose';
import { randomUUID } from 'crypto';
import { cache } from 'react';
import { cookies } from 'next/headers';
import { requireEnv } from '@/lib/env';
import { db } from '@/lib/db';
import { SESSION_COOKIE } from './session-cookie';

export { SESSION_COOKIE };
const SESSION_DAYS = 7;

// Versión para renders (layout/page comparten LA MISMA promesa por request).
// Fuera de un pase de render React (route handlers, proxy) cache() no memoiza
// y queda como llamada directa — sin cambio de comportamiento.
const getSessionInRender = cache(getSession);

export interface ActiveSession {
  userId: string;
  /** ID de sesión (jti del JWT), igual a la clave de la fila en Session. */
  jti: string;
}

const secret = () =>
  new TextEncoder().encode(requireEnv('AUTH_SECRET'));

/** Crea la sesión: firma un JWT con jti y lo deja en una cookie httpOnly.
 *  Devuelve el jti para que el llamador cree su fila en la tabla Session. */
export async function createSession(userId: string): Promise<string> {
  const jti = randomUUID();
  const token = await new SignJWT({ sub: userId, jti })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,                            // el JS del navegador no puede leerla
    secure: process.env.NODE_ENV === 'production', // solo HTTPS en producción
    // LAX, no strict: el inicio de sesión FEDERADO (OIDC) llega aquí por una
    // redirección desde otra app del grupo — navegación cross-site de primer
    // nivel en la que una cookie strict NO se enviaría y el usuario ya
    // autenticado tendría que entrar de nuevo en cada app (adiós SSO). Lax
    // envía la cookie en esa navegación pero SIGUE sin enviarla en POSTs
    // cross-site, así que el CSRF sigue cortado por diseño.
    sameSite: 'lax',
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
  return jti;
}

/** Sesión activa completa: firma válida + fila en BD viva y sin revocar. */
export async function getSession(): Promise<ActiveSession | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  let sub: string | undefined;
  let jti: string | undefined;
  try {
    // Algoritmo CLAVADO: el token solo puede ser HS256 (defensa en profundidad
    // contra confusiones de algoritmo; jose con secreto simétrico ya limita,
    // pero el pin explícito lo deja sin ambigüedad).
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    sub = typeof payload.sub === 'string' ? payload.sub : undefined;
    jti = typeof payload.jti === 'string' ? payload.jti : undefined;
  } catch {
    return null; // token expirado, manipulado o ausente
  }
  if (!sub || !jti) return null; // sin jti = token antiguo anterior a las sesiones

  const row = await db.session.findUnique({
    where: { id: jti },
    select: { userId: true, revokedAt: true, lastSeenAt: true },
  });
  if (!row || row.revokedAt || row.userId !== sub) return null; // revocada o ajena

  // Cuenta suspendida (Admin · Usuarios): aunque la fila de sesión no esté
  // revocada, la sesión no vale. Es el cinturón y tirantes que garantiza que
  // una suspensión corta el acceso AL INSTANTE en toda la app.
  const account = await db.user.findUnique({
    where: { id: sub },
    select: { suspendedAt: true },
  });
  if (!account || account.suspendedAt) return null;

  // Última actividad de la sesión (best-effort) CON VÁLVULA: escribir en cada
  // verificación ponía una escritura delante de CADA render. Refrescar como
  // mucho una vez por minuto basta para el historial y ahorra el RTT.
  if (!row.lastSeenAt || Date.now() - row.lastSeenAt.getTime() > 60_000) {
    await db.session
      .update({ where: { id: jti }, data: { lastSeenAt: new Date() } })
      .catch(() => undefined);
  }

  return { userId: sub, jti };
}

/** Devuelve el userId de la sesión activa, o null si no es válida. */
export async function getSessionUserId(): Promise<string | null> {
  // cache() de React deduplica la llamada dentro del MISMO pase de render:
  // layout y página preguntaban cada uno por su cuenta (duplicando TODAS las
  // consultas de getSession) — en producción eso era el doble de RTT a la BD.
  return (await getSessionInRender())?.userId ?? null;
}

/** Claims del JWT de sesión verificados SOLO por firma — cero consultas a BD.
 *  Suficiente para REVOCAR al cerrar sesión: revocar solo puede QUITAR acceso
 *  (nunca darlo), así que no hace falta re-chequear suspensión ni refrescar
 *  lastSeenAt. Si la fila ya estaba revocada o borrada, el revoke es no-op. */
export async function readSessionClaims(): Promise<ActiveSession | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    const sub = typeof payload.sub === 'string' ? payload.sub : undefined;
    const jti = typeof payload.jti === 'string' ? payload.jti : undefined;
    if (!sub || !jti) return null;
    return { userId: sub, jti };
  } catch {
    return null; // token expirado, manipulado o ausente
  }
}

/** Cierra la sesión eliminando la cookie. La fila de Session la revoca
 *  antes el llamador (logout) si quiere dejarla registrada. */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
