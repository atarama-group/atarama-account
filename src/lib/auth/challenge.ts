// Atarama Account — token de reto para el 2FA en el login.
//
// Cuando la contraseña es correcta pero la cuenta tiene 2FA, NO creamos sesión
// todavía: devolvemos un JWT efímero (5 minutos, propósito '2fa') que solo
// sirve para canjearla por una sesión real en /api/auth/2fa/verify entregando
// el código TOTP o un código de recuperación. Sin sesión intermedia en BD:
// si no se completa el paso 2, no queda nada vivo.
import { SignJWT, jwtVerify } from 'jose';
import { requireEnv } from '@/lib/env';

const CHALLENGE_MINUTES = 5;

const secret = () => new TextEncoder().encode(requireEnv('AUTH_SECRET'));

/** Firma el reto tras validar la contraseña del usuario. */
export async function signChallenge(userId: string): Promise<string> {
  return new SignJWT({ purpose: '2fa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setIssuedAt()
    .setExpirationTime(`${CHALLENGE_MINUTES}m`)
    .sign(secret());
}

/** Valida el reto y devuelve el userId, o null si expiró/manipulado/no es reto. */
export async function verifyChallenge(token: string): Promise<string | null> {
  try {
    const { payload } = await jwtVerify(token, secret());
    if (payload.purpose !== '2fa') return null;
    return typeof payload.sub === 'string' ? payload.sub : null;
  } catch {
    return null;
  }
}
