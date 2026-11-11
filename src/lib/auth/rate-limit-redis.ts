// Atarama Account — store de rate limit sobre Redis REST (p. ej. Upstash), sin SDK.
// Se activa solo si el entorno define UPSTASH_REDIS_REST_URL + UPSTASH_REDIS_REST_TOKEN.
// Protocolo REST de Upstash: POST con cuerpo ["incr", clave] (o pipeline de
// comandos) → {"result": ...}. Nada más que instalar.
//
// FILOSOFÍA fail-open: si Redis no responde, registramos el error y dejamos
// pasar la petición (count→0, hit→0). El límite es defensa extra, nunca una
// pieza crítica: mejor degradar a "sin límite un momento" que tumbar el login.
import type { RateStore } from './rate-limit';

const PREFIX = 'atarama:rl:'; // espacio de claves propio, no pisa nada

const url = () => process.env.UPSTASH_REDIS_REST_URL ?? '';
const token = () => process.env.UPSTASH_REDIS_REST_TOKEN ?? '';

/** Ejecuta un comando REST (comando simple o pipeline de comandos);
 *  error de red → fallback (fail-open). */
async function command<T>(
  args: (string | number)[] | (string | number)[][],
  fallback: T,
): Promise<T> {
  try {
    const res = await fetch(url(), {
      method: 'POST',
      headers: { Authorization: `Bearer ${token()}` },
      body: JSON.stringify(args),
    });
    if (!res.ok) throw new Error(`upstash REST ${res.status}`);
    const data = (await res.json()) as { result: T };
    return data.result;
  } catch (error) {
    console.error('[rate-limit] Redis REST no respondió, fail-open:', error);
    return fallback;
  }
}

export const redisStore: RateStore = {
  async hit(key, windowMs) {
    // Ventana FIJA, igual que el store en memoria: el TTL se fija SOLO cuando
    // nace la clave (v == 1) y NO se renueva con cada intento. Si se renovara
    // (PEXPIRE en cada hit), machacar la cuenta mantendría el bloqueo vivo
    // para siempre: DoS dirigido barato contra cualquier username conocido.
    // EVAL da atomicidad: INCR + PEXPIRE condicional en un solo viaje.
    const result = await command<number>(
      [
        'eval',
        "local v = redis.call('INCR', KEYS[1]); if v == 1 then redis.call('PEXPIRE', KEYS[1], ARGV[1]) end; return v",
        1,
        PREFIX + key,
        windowMs,
      ],
      0,
    );
    return result ?? 0;
  },
  async count(key) {
    const raw = await command<string | null>(['get', PREFIX + key], null);
    return raw ? parseInt(raw, 10) || 0 : 0;
  },
  async ttlMs(key) {
    const raw = await command<number>(['pttl', PREFIX + key], -2);
    return raw >= 0 ? raw : 0;
  },
  async reset(key) {
    await command(['del', PREFIX + key], 0);
  },
  async putIfAbsent(key, ttlMs) {
    // SET NX PX: reserva la clave solo si no existía. 'OK' = ganamos la
    // reserva; null = alguien ya la consumió. Un solo viaje, atómico.
    const raw = await command<string | null>(
      ['set', PREFIX + key, '1', 'px', ttlMs, 'nx'],
      null,
    );
    return raw === 'OK';
  },
};
