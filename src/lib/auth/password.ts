// Atarama Account — contraseñas: generación segura y hashing con bcrypt
import { randomInt } from 'crypto';
import bcrypt from 'bcryptjs';

// Sin caracteres ambiguos (l, I, 1, O, 0) para que sea fácil de leer y copiar.
const CHARS = {
  upper: 'ABCDEFGHJKLMNPQRSTUVWXYZ',
  lower: 'abcdefghijkmnpqrstuvwxyz',
  digits: '23456789',
  symbols: '!@#$%&*+-=?',
};

const BCRYPT_COST = 12;

/** Elige un carácter al azar sin sesgo de módulo. */
function pick(charset: string): string {
  return charset[randomInt(charset.length)];
}

/** Baraja un string con Fisher–Yates usando crypto. */
function shuffle(chars: string[]): string {
  for (let i = chars.length - 1; i > 0; i--) {
    const j = randomInt(i + 1);
    [chars[i], chars[j]] = [chars[j], chars[i]];
  }
  return chars.join('');
}

/** Genera una contraseña criptográficamente aleatoria de `length` caracteres. */
export function generatePassword(length: number): string {
  const all = Object.values(CHARS).join('');
  // Garantiza al menos un carácter de cada tipo...
  const required = Object.values(CHARS).map(pick);
  const rest = Array.from({ length: Math.max(0, length - required.length) }, () => pick(all));
  // ...y baraja para que no queden siempre al principio.
  return shuffle([...required, ...rest]).slice(0, length);
}

/** Hashea la contraseña (nunca guardamos texto plano). */
export function hashPassword(plain: string): Promise<string> {
  return bcrypt.hash(plain, BCRYPT_COST);
}

/** Compara de forma segura contra el hash guardado. */
export function verifyPassword(plain: string, hash: string): Promise<boolean> {
  return bcrypt.compare(plain, hash);
}

/** Hash ficticio para igualar tiempos de respuesta cuando el usuario no existe. */
const DUMMY_HASH = bcrypt.hashSync('tiempo-constante-atarama', BCRYPT_COST);
export { DUMMY_HASH };
