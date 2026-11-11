// Atarama Account — TOTP (verificación en dos pasos, RFC 6238) + códigos de
// recuperación. Todo local: ningún servicio de terceros, ninguna credencial.
// El usuario escanea el QR con la app autenticadora que prefiera (Google
// Authenticator, Authy, Microsoft Authenticator, 1Password…).
//
// - Secreto: 20 bytes aleatorios en base32 (RFC 4648), tal como espera cualquier app.
// - Verificación: ventana de ±1 paso de 30 s (tolera relojes ligeramente desviados).
// - Códigos de recuperación: 10 códigos de un solo uso; en BD solo vive su
//   hash SHA-256 (recoveryCodeHash), nunca el código en claro.
import { TOTP } from 'otpauth';
import { createHash, randomBytes, randomInt, timingSafeEqual } from 'crypto';

const ISSUER = 'Atarama';
const ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567'; // base32 estándar

/** Secreto nuevo en base32 estándar (RFC 4648): 20 bytes → 32 caracteres
 *  (160 bits de entropía, como recomienda RFC 4226). */
export function generateTotpSecret(): string {
  const bytes = randomBytes(20);
  let value = 0;
  let bits = 0;
  let out = '';
  for (const byte of bytes) {
    value = (value << 8) | byte;
    bits += 8;
    while (bits >= 5) {
      out += ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) out += ALPHABET[(value << (5 - bits)) & 31]; // resto (no ocurre con 20 B)
  return out;
}

/** Código TOTP válido ahora mismo para un secreto (solo para pruebas/QA). */
export function currentTotp(secret: string): string {
  const totp = new TOTP({ secret, issuer: ISSUER, digits: 6, period: 30, algorithm: 'SHA1' });
  return totp.generate();
}

/** URI otpauth:// para el QR: compatible con todas las apps autenticadoras. */
export function totpUri(secret: string, username: string): string {
  return new TOTP({ secret, issuer: ISSUER, label: username, digits: 6, period: 30 }).toString();
}

/** ¿El código de 6 dígitos vale para este secreto? Ventana ±1 paso (90 s). */
export function verifyTotp(secret: string, code: string): boolean {
  return verifyTotpDelta(secret, code) !== null;
}

/** Igual que verifyTotp pero devuelve el PASO emparejado: delta en pasos de
 *  30 s respecto a ahora (-1, 0 o +1). Sirve para el anti-replay: sumado al
 *  paso actual da el paso absoluto consumido, que se compara contra el último
 *  que la cuenta gastó (twoFactorLastPeriod). */
export function verifyTotpDelta(secret: string, code: string): number | null {
  if (!/^\d{6}$/.test(code)) return null;
  const totp = new TOTP({ secret, issuer: ISSUER, digits: 6, period: 30, algorithm: 'SHA1' });
  return totp.validate({ token: code, window: 1 });
}

/** Paso absoluto actual: épocas de 30 s desde 1970. */
export function currentPeriod(): number {
  return Math.floor(Date.now() / 1000 / 30);
}

// Alfabeto sin caracteres ambiguos (sin 0/O/1/I/L): los códigos se escriben a
// mano cuando no hay copia-pegar de por medio.
const CODE_ALPHABET = '23456789ABCDEFGHJKMNPQRSTUVWXYZ';

/** Genera `count` códigos de recuperación en claro, formato XXXX-XXXX. */
export function generateRecoveryCodes(count = 10): string[] {
  const codes: string[] = [];
  for (let i = 0; i < count; i += 1) {
    const half = () =>
      Array.from({ length: 4 }, () => CODE_ALPHABET[randomInt(CODE_ALPHABET.length)]).join('');
    codes.push(`${half()}-${half()}`);
  }
  return codes;
}

/** Normaliza un código de recuperación tal como lo escribió el usuario. */
export function normalizeRecoveryCode(raw: string): string {
  return raw.trim().toUpperCase().replace(/[\s-]+/g, '');
}

/** Hash SHA-256 (hex) del código normalizado: lo único que toca la BD. */
export function recoveryCodeHash(code: string): string {
  return createHash('sha256').update(normalizeRecoveryCode(code)).digest('hex');
}

/** Comparación en tiempo constante (evita filtrar por longitud de prefijo). */
export function sameHash(a: string, b: string): boolean {
  const bufA = Buffer.from(a, 'hex');
  const bufB = Buffer.from(b, 'hex');
  return bufA.length === bufB.length && timingSafeEqual(bufA, bufB);
}
