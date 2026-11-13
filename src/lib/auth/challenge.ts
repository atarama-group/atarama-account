// Atarama Account — token de reto para el 2FA en el login.
//
// Cuando la contraseña es correcta pero la cuenta tiene 2FA, NO creamos sesión
// todavía: devolvemos un JWT efímero (5 minutos, propósito '2fa') que solo
// sirve para canjearla por una sesión real en /api/auth/2fa/verify entregando
// el código TOTP o un código de recuperación. Sin sesión intermedia en BD:
// si no se completa el paso 2, no queda nada vivo.
import { SignJWT, jwtVerify } from 'jose';
import { randomUUID } from 'crypto';
import { requireEnv } from '@/lib/env';

const CHALLENGE_MINUTES = 5;

const secret = () => new TextEncoder().encode(requireEnv('AUTH_SECRET'));

/** Firma el reto tras validar la contraseña del usuario. */
export async function signChallenge(userId: string): Promise<string> {
  return new SignJWT({ purpose: '2fa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(userId)
    .setJti(randomUUID()) // identidad del reto: permite consumirlo UNA vez
    .setIssuedAt()
    .setExpirationTime(`${CHALLENGE_MINUTES}m`)
    .sign(secret());
}

/** Valida el reto y devuelve userId + jti, o null si expiró/manipulado/no es reto. */
export async function verifyChallenge(token: string): Promise<{ userId: string; jti: string } | null> {
  try {
    // Algoritmo CLAVADO (HS256): mismo criterio que la sesión.
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    if (payload.purpose !== '2fa') return null;
    if (typeof payload.sub !== 'string' || typeof payload.jti !== 'string') return null;
    return { userId: payload.sub, jti: payload.jti };
  } catch {
    return null;
  }
}
