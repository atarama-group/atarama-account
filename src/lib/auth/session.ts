// Atarama Account — sesión JWT firmada, guardada en cookie httpOnly
import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { requireEnv } from '@/lib/env';

export const SESSION_COOKIE = 'atarama_session';
const SESSION_DAYS = 7;

const secret = () =>
  new TextEncoder().encode(requireEnv('AUTH_SECRET'));

/** Crea la sesión: firma un JWT y lo deja en una cookie httpOnly. */
export async function createSession(userId: string): Promise<void> {
  const token = await new SignJWT({ sub: userId })
    .setProtectedHeader({ alg: 'HS256' })
    .setIssuedAt()
    .setExpirationTime(`${SESSION_DAYS}d`)
    .sign(secret());

  const store = await cookies();
  store.set(SESSION_COOKIE, token, {
    httpOnly: true,                            // el JS del navegador no puede leerla
    secure: process.env.NODE_ENV === 'production', // solo HTTPS en producción
    sameSite: 'strict',                        // no se envía desde otros sitios (anti-CSRF)
    path: '/',
    maxAge: SESSION_DAYS * 24 * 60 * 60,
  });
}

/** Devuelve el userId de la sesión activa, o null si no es válida. */
export async function getSessionUserId(): Promise<string | null> {
  const store = await cookies();
  const token = store.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  try {
    const { payload } = await jwtVerify(token, secret());
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null; // token expirado, manipulado o ausente
  }
}

/** Cierra la sesión eliminando la cookie. */
export async function destroySession(): Promise<void> {
  const store = await cookies();
  store.delete(SESSION_COOKIE);
}
