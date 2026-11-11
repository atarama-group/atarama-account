// Atarama Account — guard único para TODOS los endpoints.
// Combina: limitador anti fuerza bruta + validación de entrada + errores genéricos.
import { NextRequest, NextResponse } from 'next/server';
import { ZodType } from 'zod';
import { rateLimit } from './rate-limit';

/** Extrae la IP real detrás del proxy/gateway. */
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
 * Rate limit por IP + nombre del endpoint.
 * Devuelve una Response 429 si se superó el límite, o null si puede continuar.
 */
export function guardApi(
  request: NextRequest,
  endpoint: string,
  limit: number,
  windowMs: number,
): NextResponse | null {
  const result = rateLimit(`${endpoint}:${clientIp(request)}`, limit, windowMs);
  if (result.ok) return null;

  const response = jsonError(429, 'Demasiados intentos. Espera un momento.');
  response.headers.set('Retry-After', String(result.retryAfterSeconds));
  return response;
}

/**
 * Lee y valida el cuerpo JSON con un esquema zod.
 * Devuelve los datos validados, o una Response 400 lista para devolver.
 */
export async function parseBody<T>(
  request: NextRequest,
  schema: ZodType<T>,
): Promise<T | NextResponse> {
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, 'Cuerpo JSON inválido.');
  }

  const result = schema.safeParse(raw);
  if (!result.success) return jsonError(400, 'Datos inválidos.');
  return result.data;
}
