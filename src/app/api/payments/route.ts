// POST /api/payments — los cobros del GRUPO, centralizados (espejo del correo).
//
// Las demás apps de Atarama Group NO configuran su propio MercadoPago: llaman
// aquí con su clave y Atarama Account crea el enlace de pago en DÓLARES con
// el token activo (Admin · Pagos) o el del entorno.
//
//   Authorization: Bearer atpa_…
//   { "amount": 49.99, "description": "Plan Pro anual",
//     "externalReference": "orden-123", "payerEmail": "cliente@app.com",
//     "backUrls": { "success": "https://app.com/gracias" } }
//
// Defensas, en el orden en que se aplican (mismas que /api/email/send):
//   1. Límite por IP (flood sin clave): 120/min.
//   2. Tamaño del cuerpo: content-length > 128 KB → 413 (y re-check tras leer).
//   3. Clave de API: `Authorization: Bearer atpa_…` verificada POR HASH contra
//      PaymentAppKey. Falta/mal/revocada → el MISMO 401 genérico.
//   4. Límite POR CLAVE: 20/min y 300/hora (protege la cuenta de MercadoPago).
//   5. Cuerpo estricto (zod strictObject: campos desconocidos → 400): importe
//      0.50–100 000 USD con máx. 2 decimales, descripción ≤ 200, URLs de
//      retorno https, correo del pagador opcional. El TOKEN nunca viaja con
//      la petición: las apps no pueden elegir con qué cuenta cobran.
//   6. Creación con timeout (15 s) y error truncado sin secretos.
//   7. Cada intento real queda en el historial (payment_create, evento de
//      sistema sin userId) con la clave que lo pidió; los rechazos NO se
//      registran (el log no se llena de basura de bots).
// La respuesta jamás incluye la clave, ni el token, ni stack traces.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { clientIp, jsonError } from '@/lib/auth/guard';
import { rateLimit } from '@/lib/auth/rate-limit';
import { logActivity } from '@/lib/auth/activity';
import { verifyPaymentKey } from '@/lib/payments/appkeys';
import { createPaymentLink, NO_PROVIDER_ERROR } from '@/lib/payments/payments';

const LIMIT_IP = 120;
const LIMIT_IP_WINDOW = 60 * 1000;
const LIMIT_KEY_MIN = 20;
const LIMIT_KEY_HOUR = 300;
const LIMIT_KEY_MIN_WINDOW = 60 * 1000;
const LIMIT_KEY_HOUR_WINDOW = 60 * 60 * 1000;

const MAX_BODY_BYTES = 64 * 1024;
const MAX_REF = 200;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Importe en USD: 0.50–100 000 con como mucho 2 decimales (el número en JSON
// no tiene formato; la regla se aplica sobre céntimos, ver el refine).
const AMOUNT_MIN = 0.5;
const AMOUNT_MAX = 100_000;
const urlHttps = z.string().max(300).refine((u) => /^https:\/\/[^\s]+$/.test(u));

const bodySchema = z
  .strictObject({
    amount: z.number().finite(),
    description: z.string().min(1).max(200),
    externalReference: z.string().max(MAX_REF).optional(),
    payerEmail: z.string().max(254).optional(),
    backUrls: z
      .strictObject({
        success: urlHttps.optional(),
        failure: urlHttps.optional(),
        pending: urlHttps.optional(),
      })
      .optional(),
  })
  .refine((b) => b.description.trim().length > 0)
  .refine((b) => {
    if (b.amount < AMOUNT_MIN || b.amount > AMOUNT_MAX) return false;
    // Máx. 2 decimales SIN la trampa de coma flotante: 19.99×100 da
    // 1998.9999999999998 y una comparación exacta rechazaría un importe
    // PERFECTAMENTE válido (bug hallado en la auditoría v3). Se valida en
    // céntimos redondeados con tolerancia de 1e-6.
    const cents = Math.round(b.amount * 100);
    return Math.abs(cents - b.amount * 100) <= 1e-6;
  })
  .refine((b) => !b.payerEmail || EMAIL_RE.test(b.payerEmail.trim()));

/** 429 con Retry-After, igual que el resto de la app. */
function tooMany(retryAfterSeconds: number): NextResponse {
  const res = jsonError(429, 'Demasiadas solicitudes. Espera un momento.');
  res.headers.set('Retry-After', String(Math.max(1, retryAfterSeconds)));
  return res;
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request);

  // 1. Flood por IP (con o sin clave: el límite fino va por clave).
  const ipLimit = await rateLimit(`payments-ip:${ip}`, LIMIT_IP, LIMIT_IP_WINDOW);
  if (!ipLimit.ok) return tooMany(ipLimit.retryAfterSeconds);

  // 2. Tamaño del cuerpo, antes de leer nada.
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return jsonError(413, 'Cuerpo demasiado grande.');
  const rawText = await request.text().catch(() => '');
  if (Buffer.byteLength(rawText) > MAX_BODY_BYTES) return jsonError(413, 'Cuerpo demasiado grande.');

  // 3. Clave de API por hash: falta, mal formada, desconocida o revocada →
  //    el mismo 401 (no se filtra el motivo). "bearer" en minúsculas vale.
  const auth = request.headers.get('authorization') ?? '';
  const rawKey = auth.match(/^bearer\s+(\S+)$/i)?.[1] ?? '';
  const appKey = await verifyPaymentKey(rawKey);
  if (!appKey) return jsonError(401, 'Clave de API inválida.');

  // 4. Límite por clave (ráfaga y hora).
  const minute = await rateLimit(`payments-key:${appKey.id}`, LIMIT_KEY_MIN, LIMIT_KEY_MIN_WINDOW);
  if (!minute.ok) return tooMany(minute.retryAfterSeconds);
  const hour = await rateLimit(`payments-key-h:${appKey.id}`, LIMIT_KEY_HOUR, LIMIT_KEY_HOUR_WINDOW);
  if (!hour.ok) return tooMany(hour.retryAfterSeconds);

  // 5. Cuerpo estricto.
  let raw: unknown;
  try {
    raw = JSON.parse(rawText);
  } catch {
    return jsonError(400, 'Cuerpo JSON inválido.');
  }
  const body = bodySchema.safeParse(raw);
  if (!body.success) return jsonError(400, 'Datos inválidos.');

  // 6. Enlace de pago (el token es el de la configuración: no se acepta otro).
  const result = await createPaymentLink({
    amount: body.data.amount,
    description: body.data.description,
    externalReference: body.data.externalReference?.trim() || '',
    payerEmail: body.data.payerEmail?.trim() || undefined,
    backUrls: body.data.backUrls,
    sourceApp: appKey.name,
  });

  // 7. Testigo en el historial (evento de sistema: sin userId).
  const detail = result.ok
    ? `App "${appKey.name}" vía ${result.provider}: $${body.data.amount.toFixed(2)} USD — enlace creado`
    : `App "${appKey.name}" vía ${result.provider || '?'}: fallo — ${result.error}`;
  await logActivity({
    type: 'payment_create',
    detail,
    ip,
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });

  if (result.ok) {
    return NextResponse.json({
      ok: true,
      provider: result.provider,
      currency: 'USD',
      amount: body.data.amount,
      paymentId: result.id,
      url: result.url,
    });
  }
  return jsonError(result.error === NO_PROVIDER_ERROR ? 503 : 502, result.error);
}
