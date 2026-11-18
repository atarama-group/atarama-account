// Atarama Account — limitador de peticiones anti fuerza bruta.
//
// El store es CONECTABLE:
//   - Sin configurar nada → memoria del proceso (Map). Perfecto en local y en
//     una sola instancia.
//   - Con UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN en el entorno →
//     Redis REST vía fetch (sin SDK): el límite es REAL en serverless, donde
//     cada instancia lambda tendría su propio Map y un atacante podría
//     repartir peticiones entre ellas.
// Ambos exponen las mismas 4 operaciones, así que el resto del código no sabe
// (ni le importa) cuál está detrás.
export interface RateStore {
  /** Suma 1 a la clave y devuelve el total vigente (crea la ventana si es nueva). */
  hit(key: string, windowMs: number): Promise<number>;
  /** Lee el contador vigente SIN incrementarlo. */
  count(key: string): Promise<number>;
  /** Milisegundos que le quedan a la ventana (para Retry-After). */
  ttlMs(key: string): Promise<number>;
  /** Pone el contador a cero (p. ej. tras un login correcto). */
  reset(key: string): Promise<void>;
  /** Reserva la clave SI NO existía (true). false = ya estaba reservada.
   *  Para consumos de un solo uso, p. ej. el reto 2FA del login. */
  putIfAbsent(key: string, ttlMs: number): Promise<boolean>;
}

// loadEnv se usa antes de elegir store: el .env local puede traer las
// credenciales de Upstash (en producción no hay .env y sobra).
import { loadEnv } from '../env';

// ── Store en memoria (por defecto) ──────────────────────────────────────────
const attempts = new Map<string, { count: number; resetAt: number }>();

// Limpieza periódica para que el Map no crezca sin control.
const CLEAN_EVERY_MS = 60_000;
if (typeof setInterval === 'function') {
  const timer = setInterval(() => {
    const now = Date.now();
    for (const [key, entry] of attempts) {
      if (entry.resetAt < now) attempts.delete(key);
    }
  }, CLEAN_EVERY_MS);
  timer.unref?.();
}

const memoryStore: RateStore = {
  async hit(key, windowMs) {
    const now = Date.now();
    const entry = attempts.get(key);
    if (!entry || entry.resetAt < now) {
      attempts.set(key, { count: 1, resetAt: now + windowMs });
      return 1;
    }
    entry.count += 1;
    return entry.count;
  },
  async count(key) {
    const entry = attempts.get(key);
    return entry && entry.resetAt >= Date.now() ? entry.count : 0;
  },
  async ttlMs(key) {
    const entry = attempts.get(key);
    if (!entry || entry.resetAt < Date.now()) return 0;
    return entry.resetAt - Date.now();
  },
  async reset(key) {
    attempts.delete(key);
  },
  async putIfAbsent(key, ttlMs) {
    const now = Date.now();
    const existing = attempts.get(key);
    if (existing && existing.resetAt >= now) return false; // ya reservada
    attempts.set(key, { count: 1, resetAt: now + ttlMs });
    return true;
  },
};

// ── Selección perezosa del store ─────────────────────────────────────────────
let chosen: RateStore | null = null;

/** Store activo: Redis REST si hay credenciales en el entorno, memoria si no. */
export async function rateStore(): Promise<RateStore> {
  if (!chosen) {
    loadEnv(); // lee .env si existe (local); en producción no hay nada que leer
    if (process.env.UPSTASH_REDIS_REST_URL && process.env.UPSTASH_REDIS_REST_TOKEN) {
      // Import diferido: el módulo redis (y su prefijo de claves) solo carga si se usa.
      chosen = (await import('./rate-limit-redis')).redisStore;
    } else {
      chosen = memoryStore;
    }
  }
  return chosen;
}

export interface RateResult {
  ok: boolean;
  retryAfterSeconds: number;
}

/** Registra un intento. Devuelve `ok: false` si se superó el límite. */
export async function rateLimit(
  key: string,
  limit: number,
  windowMs: number,
): Promise<RateResult> {
  const store = await rateStore();
  const n = await store.hit(key, windowMs);
  if (n <= limit) return { ok: true, retryAfterSeconds: 0 };
  const retryAfterSeconds = Math.ceil((await store.ttlMs(key)) / 1000);
  return { ok: false, retryAfterSeconds: Math.max(1, retryAfterSeconds) };
}

// ── Throttle por CUENTA (no por IP) ─────────────────────────────────────────
// Para ataques que rotan IPs: cuenta intentos fallidos contra una MISMA cuenta
// o un MISMO userId. El que rota IPs se salta el límite por IP, pero el
// contador de la cuenta sigue creciendo.
//
// Tradeoff DOCUMENTADO (auditoría v6.8): este límite permite un DoS de
// disponibilidad — 10 fallos con el username de la víctima la dejan fuera 5
// minutos (y rotando, indefinidamente), SIN que el atacante sepa la clave. Se
// ACEPTA a propósito: es el único freno barato contra la rotación de IPs sobre
// contraseñas débiles (la alternativa, backoff progresivo, también castiga a
// la víctima legítima que reintenta). Capas que compensan: límites por IP,
// política de contraseña, 2FA en cuentas staff y el lockout NO revela si la
// cuenta existe (la respuesta es idéntica a la de credencial incorrecta).
export const ACCOUNT_LOGIN_LIMIT = 10;
export const ACCOUNT_VERIFY_LIMIT = 10;
export const ACCOUNT_WINDOW_MS = 5 * 60 * 1000;

/** ¿Cuántos intentos fallidos lleva esta cuenta? (0 si ninguno vigente) */
export async function accountAttempts(key: string): Promise<number> {
  return (await rateStore()).count(key);
}

/** Registra un intento fallido contra la cuenta. */
export async function bumpAccountAttempts(
  key: string,
  windowMs = ACCOUNT_WINDOW_MS,
): Promise<number> {
  return (await rateStore()).hit(key, windowMs);
}

/** Tras un éxito, la cuenta empieza de cero. */
export async function clearAccountAttempts(key: string): Promise<void> {
  await (await rateStore()).reset(key);
}
