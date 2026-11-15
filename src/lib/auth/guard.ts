// Atarama Account — guard único para TODOS los endpoints.
// Combina: limitador anti fuerza bruta + validación de entrada + errores genéricos.
import { NextRequest, NextResponse } from 'next/server';
import { ZodType } from 'zod';
import { rateLimit, accountAttempts, rateStore } from './rate-limit';

/** Extrae la IP real detrás del proxy/gateway.
 *  CONFIANZA: esta app se despliega tras Vercel o tras Caddy, y ambos
 *  REESCRIBEN X-Forwarded-For con la IP del cliente real (no la añaden), así
 *  que el primer valor es fiable. Detrás de OTRO proxy configurable, asegúrate
 *  de que también lo reescriba (header_up en Caddy), o un cliente podría
 *  falsear su IP y saltarse el límite por IP. */
export function clientIp(request: NextRequest): string {
  return (
    request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ??
    request.headers.get('x-real-ip') ??
    'desconocida'
  );
}

/** Respuesta de error estandarizada (nunca filtra detalles internos). */
export function jsonError(status: number, message: string): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/**
 * Rate limit por IP + nombre del endpoint (el store es conectable: memoria o
 * Redis REST). Devuelve una Response 429 si se superó el límite, o null.
 */
export async function guardApi(
  request: NextRequest,
  endpoint: string,
  limit: number,
  windowMs: number,
): Promise<NextResponse | null> {
  const result = await rateLimit(`${endpoint}:${clientIp(request)}`, limit, windowMs);
  if (result.ok) return null;

  const response = jsonError(429, 'Demasiados intentos. Espera un momento.');
  response.headers.set('Retry-After', String(result.retryAfterSeconds));
  return response;
}

/**
 * Throttle por CUENTA: bloquea cuando `key` (username o userId) acumula
 * demasiados intentos fallidos, INDEPENDIENTEMENTE de la IP. Mensaje
 * idéntico al del límite por IP: no filtra si la cuenta existe o no.
 */
export async function guardAccount(
  key: string,
  limit: number,
  windowMs: number,
): Promise<NextResponse | null> {
  const attempts = await accountAttempts(key);
  if (attempts < limit) return null;

  const ttl = await (await rateStore()).ttlMs(key);
  const response = jsonError(429, 'Demasiados intentos. Espera un momento.');
  response.headers.set('Retry-After', String(Math.max(1, Math.ceil(ttl / 1000))));
  return response;
}

/**
 * Lee y valida el cuerpo JSON con un esquema zod.
 * Devuelve los datos validados, o una Response 400 lista para devolver.
 * TOPE DURO de 64 KB: ningún JSON de la app necesita más (email/send tiene su
 * propio límite de 128 KB por aparte) y sin tope un POST gigantesco reservaría
 * memoria sin control — auto-DoS barato contra cualquier endpoint.
 */
const MAX_BODY_BYTES = 64 * 1024;

export async function parseBody<T>(
  request: NextRequest,
  schema: ZodType<T>,
): Promise<T | NextResponse> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return jsonError(413, 'Cuerpo demasiado grande.');

  const rawText = await request.text().catch(() => null);
  if (rawText === null) return jsonError(400, 'Cuerpo JSON inválido.');
  // POR BYTES, no por caracteres: con UTF-8 multibyte, un cuerpo de "64 KB de
  // caracteres" puede pesar hasta 4× más en memoria. El tope real es este.
  if (Buffer.byteLength(rawText) > MAX_BODY_BYTES) return jsonError(413, 'Cuerpo demasiado grande.');

  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return jsonError(400, 'Cuerpo JSON inválido.');
  }

  const result = schema.safeParse(raw);
  if (!result.success) {
    // El PRIMER problema en vez de un «Datos inválidos» ciego: cada schema ya
    // escribe sus mensajes para la UI (p. ej. «Debes aceptar los Términos…»
    // del registro) y el usuario merece saber QUÉ falta, no solo que algo
    // falló. Fallback genérico si un issue no trae mensaje.
    const first = result.error.issues[0]?.message;
    return jsonError(400, first ?? 'Datos inválidos.');
  }
  return result.data;
}
