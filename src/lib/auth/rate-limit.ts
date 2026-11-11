// Atarama Account — limitador de peticiones en memoria (ventana fija)
// Anti fuerza bruta: cada clave solo puede hacer `limit` peticiones por ventana.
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

export interface RateResult {
  ok: boolean;
  retryAfterSeconds: number;
}

/** Registra un intento. Devuelve `ok: false` si se superó el límite. */
export function rateLimit(key: string, limit: number, windowMs: number): RateResult {
  const now = Date.now();
  const entry = attempts.get(key);

  if (!entry || entry.resetAt < now) {
    attempts.set(key, { count: 1, resetAt: now + windowMs });
    return { ok: true, retryAfterSeconds: 0 };
  }

  entry.count += 1;
  if (entry.count > limit) {
    return { ok: false, retryAfterSeconds: Math.ceil((entry.resetAt - now) / 1000) };
  }
  return { ok: true, retryAfterSeconds: 0 };
}
