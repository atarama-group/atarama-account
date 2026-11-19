// Atarama Account — guard único para TODOS los endpoints.
// Combina: limitador anti fuerza bruta + validación de entrada + errores genéricos.
import { NextRequest, NextResponse } from 'next/server';
import { ZodType } from 'zod';
import { rateLimit, accountAttempts, rateStore } from './rate-limit';

/** Extrae la IP real detrás del proxy/gateway.
 *  CONFIANZA (v6.8): se toma el ÚLTIMO valor de X-Forwarded-For — el que el
 *  ÚLTIMO proxy de confianza escribió. Si el proxy REESCRIBE la cabecera
 *  (header_up X-Forwarded-For {remote_host} en Caddy), hay un solo valor y
 *  coincide con el primero; si un proxy AÑADE en vez de reescribir, el último
 *  sigue siendo el cliente real y el atacante no puede falsear su IP rotando
 *  un XFF spoofed al frente. Detrás de OTRO proxy configurable, asegúrate de
 *  que también lo reescriba o añada el valor del cliente al FINAL. */
export function clientIp(request: NextRequest): string {
  const xff = request.headers.get('x-forwarded-for');
  return (
    (xff ? xff.split(',').pop() : undefined)?.trim() ||
    request.headers.get('x-real-ip') ||
    'desconocida'
  );
}

/** Respuesta de error estandarizada (nunca filtra detalles internos). */
export function jsonError(status: number, message: string): NextResponse {
  return NextResponse.json({ error: message }, { status });
}

/** ¿Se puede leer este multipart con seguridad? Los clientes legítimos
 *  (navegador, fetch con FormData) SIEMPRE declaran content-length; si falta
 *  (Transfer-Encoding: chunked) o excede el tope, request.formData()
 *  bufferearía el cuerpo COMPLETO en memoria antes de poder medir el archivo:
 *  DoS de memoria barato. Se rechaza ANTES de leer un solo byte.
 *  maxBytes = tope del cuerpo total (archivo + campos + overhead del form). */
export function multipartCapped(request: NextRequest, maxBytes: number): boolean {
  const header = request.headers.get('content-length');
  if (!header) return false; // chunked sin declaración: no se acepta
  const length = Number(header);
  return Number.isInteger(length) && length >= 0 && length <= maxBytes;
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
