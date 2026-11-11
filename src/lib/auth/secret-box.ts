// Atarama Account — cifrado EN REPOSO del secreto TOTP (AES-256-GCM).
//
// Por qué: el secreto TOTP equivale a un segundo factor completo. Guardarlo en
// claro convierte un simple dump de la BD en un 2FA saltado. Aquí se cifra con
// una clave DERIVADA de AUTH_SECRET (scrypt, salt fijo): cero credenciales
// nuevas, cero servicios externos — si la BD se filtra pero AUTH_SECRET no
// (van en sitios distintos: BD vs entorno de Vercel), el secreto es inútil.
//
// Formato en BD: "v1:" + base64url(iv[12] | tag[16] | ciphertext).
// Migración transparente: un valor guardado por una versión antigua (base32 en
// claro, sin prefijo) se lee tal cual; se re-cifrará la próxima vez que el
// usuario regenere el secreto (setup). Y si el descifrado falla (dato
// manipulado o AUTH_SECRET rotado) se devuelve vacío: el código no verificará
// y los códigos de recuperación siguen funcionando para entrar.
import { createCipheriv, createDecipheriv, scryptSync, randomBytes } from 'crypto';
import { requireEnv } from '@/lib/env';

const PREFIX = 'v1:';
const SALT = 'atarama:totp:v1';

function derivedKey(): Buffer {
  return scryptSync(requireEnv('AUTH_SECRET'), SALT, 32);
}

/** Cifra un secreto en claro para la BD. */
export function sealSecret(plain: string): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', derivedKey(), iv);
  const ct = Buffer.concat([cipher.update(plain, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return PREFIX + Buffer.concat([iv, tag, ct]).toString('base64url');
}

/** Descifra el secreto de la BD; acepta valores legados sin cifrar.
 *  Dato inválido o clave cambiada → '' (nunca lanza). */
export function openSecret(stored: string): string {
  if (!stored.startsWith(PREFIX)) return stored;
  try {
    const raw = Buffer.from(stored.slice(PREFIX.length), 'base64url');
    const iv = raw.subarray(0, 12);
    const tag = raw.subarray(12, 28);
    const ct = raw.subarray(28);
    const decipher = createDecipheriv('aes-256-gcm', derivedKey(), iv);
    decipher.setAuthTag(tag);
    return Buffer.concat([decipher.update(ct), decipher.final()]).toString('utf8');
  } catch {
    return '';
  }
}
