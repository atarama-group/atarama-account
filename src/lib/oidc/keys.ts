// Atarama Account — clave de firma de id_tokens (OIDC, RS256).
//
// La primera petición genera una RSA-2048 y guarda su JWK PRIVADO en la tabla
// OidcSigningKey (kid único). El JWKS público sirve la mitad pública para que
// CUALQUIER app verifique la firma de los id_tokens sin secretos compartidos.
// Concurrency: si dos procesos crean la clave a la vez, el índice único de
// `kid` resuelve la carrera (P2002 → relee la ganadora).
import { generateKeyPairSync, randomBytes } from 'crypto';
import { importJWK, SignJWT, type JWTPayload } from 'jose';
import { db } from '@/lib/db';

export interface SigningKey {
  kid: string;
  privateJwk: Record<string, string>;
}

/** La clave activa (la más reciente). Se crea al primer uso. */
export async function activeSigningKey(): Promise<SigningKey> {
  const existing = await db.oidcSigningKey.findFirst({
    orderBy: { createdAt: 'desc' },
  });
  if (existing) {
    return { kid: existing.kid, privateJwk: JSON.parse(existing.privateJwk) };
  }

  const { privateKey } = generateKeyPairSync('rsa', { modulusLength: 2048 });
  const jwk = privateKey.export({ format: 'jwk' }) as Record<string, string>;
  const kid = randomBytes(6).toString('hex'); // 12 chars, cabe en VARCHAR(16)
  try {
    await db.oidcSigningKey.create({
      data: { kid, privateJwk: JSON.stringify(jwk) },
    });
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code !== 'P2002') throw error; // otra instancia ganó: sigue con la suya
    const winner = await db.oidcSigningKey.findFirst({ orderBy: { createdAt: 'desc' } });
    if (!winner) throw error;
    return { kid: winner.kid, privateJwk: JSON.parse(winner.privateJwk) };
  }
  return { kid, privateJwk: jwk };
}

/** Mitad pública del JWK (sin d/p/q/dp/dq/qi): lo que sirve el JWKS. */
export function publicJwkOf(key: SigningKey): Record<string, string> {
  const { kty, n, e } = key.privateJwk;
  return { kty, n, e, kid: key.kid, alg: 'RS256', use: 'sig' };
}

/** Firma un id_token RS256 (header con kid para que la app busque en el JWKS). */
export async function signIdToken(claims: JWTPayload): Promise<string> {
  const key = await activeSigningKey();
  const privateKey = await importJWK(key.privateJwk, 'RS256');
  return new SignJWT(claims)
    .setProtectedHeader({ alg: 'RS256', kid: key.kid, typ: 'JWT' })
    .sign(privateKey);
}
