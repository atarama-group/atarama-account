// Atarama Account — utilidades de RECUPERACIÓN DE CUENTA: tokens de reset de
// contraseña y códigos de verificación de correo. Ambos comparten la misma
// filosofía que los RecoveryCode de 2FA: en la BD vive SOLO el hash SHA-256 —
// el valor crudo (enlace o código) viaja únicamente por el correo —, son de un
// solo uso (usedAt) y expiran solos (30 min el enlace, 10 min el código).
import { createHash, randomBytes, randomInt } from 'crypto';

export const RESET_TTL_MS = 30 * 60 * 1000; // el enlace vive 30 minutos
export const VERIFY_TTL_MS = 10 * 60 * 1000; // el código vive 10 minutos

/** Hash SHA-256 hex (64 chars) — el formato que guardan las dos tablas. */
export function sha256(value: string): string {
  return createHash('sha256').update(value).digest('hex');
}

/** Token crudo de reset (≈43 chars, 256 bits) + su hash para la BD. */
export function newResetToken(): { raw: string; hash: string } {
  const raw = randomBytes(32).toString('base64url');
  return { raw, hash: sha256(raw) };
}

/** Código de verificación de 6 dígitos + su hash para la BD. */
export function newVerifyCode(): { raw: string; hash: string } {
  const raw = String(randomInt(0, 1_000_000)).padStart(6, '0');
  return { raw, hash: sha256(raw) };
}
