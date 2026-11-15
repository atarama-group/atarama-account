// POST /api/email/send — el correo del GRUPO, centralizado.
//
// Las demás apps de Atarama Group NO configuran su propio email: llaman aquí
// con su clave y Atarama Account envía con el proveedor activo (Admin · Email).
//
//   Authorization: Bearer atma_…
//   { "to": "user@app.com", "subject": "…", "text": "…" | "html": "…" }
//
// Defensas, en el orden en que se aplican:
//   1. Límite por IP (flood sin clave): 120/min.
//   2. Tamaño del cuerpo: content-length > 128 KB → 413 (y re-check tras leer).
//   3. Clave de API: `Authorization: Bearer atma_…` verificada POR HASH contra
//      EmailAppKey (la cruda jamás se guarda). Falta/mal/revocada → el MISMO
//      401 genérico, sin filtrar cuál de las tres fue.
//   4. Límite POR CLAVE: 20/min y 300/hora (protege la cuota del proveedor).
//   5. Cuerpo estricto (zod strictObject: campos desconocidos → 400, así un
//      `from` malintencionado no se cuela): emails válidos, máx. 25 destino­
//      rios, asunto ≤ 200, texto ≤ 20 KB, html ≤ 60 KB, y al menos un cuerpo.
//      El REMITENTE siempre es el de la configuración: nadie puede suplantarlo.
//   6. Envío con timeout (15 s) y error truncado sin secretos.
//   7. Cada intento real queda en el historial (email_send, evento de sistema
//      sin userId) con la clave que lo pidió; los rechazos NO se registran
//      (así el log no se llena de basura de bots).
// La respuesta jamás incluye la clave, ni la configuración, ni stack traces.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { clientIp, jsonError } from '@/lib/auth/guard';
import { rateLimit } from '@/lib/auth/rate-limit';
import { logActivity } from '@/lib/auth/activity';
import { verifyAppKey } from '@/lib/email/appkeys';
import { sendEmail, NO_PROVIDER_ERROR } from '@/lib/email/send';

const LIMIT_IP = 120; // flood sin clave válida
const LIMIT_IP_WINDOW = 60 * 1000;
const LIMIT_KEY_MIN = 20; // ráfaga por app
const LIMIT_KEY_HOUR = 300; // techo sostenido por app (cuota del proveedor)
const LIMIT_KEY_MIN_WINDOW = 60 * 1000;
const LIMIT_KEY_HOUR_WINDOW = 60 * 60 * 1000;

const MAX_BODY_BYTES = 128 * 1024;
const MAX_TO = 25;
const MAX_TEXT = 20_000;
const MAX_HTML = 60_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const bodySchema = z
  .strictObject({
    to: z.union([z.string().max(254), z.array(z.string().max(254)).min(1).max(MAX_TO)]),
    subject: z.string().min(1).max(200),
    text: z.string().max(MAX_TEXT).optional(),
    html: z.string().max(MAX_HTML).optional(),
    replyTo: z.string().max(254).optional(),
  })
  .refine((b) => b.subject.trim().length > 0) // "   " no es un asunto
  .refine((b) => (Array.isArray(b.to) ? b.to : [b.to]).every((e) => EMAIL_RE.test(e.trim())))
  .refine((b) => !b.replyTo || EMAIL_RE.test(b.replyTo.trim()))
  .refine((b) => ((b.text ?? '') + (b.html ?? '')).trim().length > 0);

/** 429 con Retry-After, igual que el resto de la app. */
function tooMany(retryAfterSeconds: number): NextResponse {
  const res = jsonError(429, 'Demasiados envíos. Espera un momento.');
  res.headers.set('Retry-After', String(Math.max(1, retryAfterSeconds)));
  return res;
}

export async function POST(request: NextRequest) {
  const ip = clientIp(request);

  // 1. Flood por IP (con o sin clave: el límite fino va por clave).
  const ipLimit = await rateLimit(`email-send-ip:${ip}`, LIMIT_IP, LIMIT_IP_WINDOW);
  if (!ipLimit.ok) return tooMany(ipLimit.retryAfterSeconds);

  // 2. Tamaño del cuerpo, antes de leer nada.
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_BODY_BYTES) return jsonError(413, 'Cuerpo demasiado grande.');
  const rawText = await request.text().catch(() => '');
  if (Buffer.byteLength(rawText) > MAX_BODY_BYTES) return jsonError(413, 'Cuerpo demasiado grande.');

  // 3. Clave de API por hash: falta, mal formada, desconocida o revocada →
  //    el mismo 401 (no se filtra el motivo). El ESQUEMA del header es
  //    case-insensitive por RFC 7235: "bearer" vale igual que "Bearer".
  const auth = request.headers.get('authorization') ?? '';
  const rawKey = auth.match(/^bearer\s+(\S+)$/i)?.[1] ?? '';
  const appKey = await verifyAppKey(rawKey);
  if (!appKey) return jsonError(401, 'Clave de API inválida.');

  // 4. Límite por clave (ráfaga y hora).
  const minute = await rateLimit(`email-send-key:${appKey.id}`, LIMIT_KEY_MIN, LIMIT_KEY_MIN_WINDOW);
  if (!minute.ok) return tooMany(minute.retryAfterSeconds);
  const hour = await rateLimit(`email-send-key-h:${appKey.id}`, LIMIT_KEY_HOUR, LIMIT_KEY_HOUR_WINDOW);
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

  const to = (Array.isArray(body.data.to) ? body.data.to : [body.data.to]).map((e) => e.trim());

  // 6. Envío (el remitente es el de la configuración: no se acepta `from`).
  const result = await sendEmail({
    to,
    subject: body.data.subject,
    text: body.data.text,
    html: body.data.html,
    replyTo: body.data.replyTo?.trim() || undefined,
  });

  // 7. Testigo en el historial (evento de sistema: sin userId). Si el filtro
  // de opt-out (send.ts) apartó destinatarios, queda escrito aquí y en la
  // respuesta para que la app sepa a quién NO se le envió.
  const skipNote =
    'skippedOptOut' in result && result.skippedOptOut.length > 0
      ? ` · opt-out apartó ${result.skippedOptOut.length}`
      : '';
  const detail = result.ok
    ? `App "${appKey.name}" vía ${result.provider}: ${to.length} destinatario(s) — enviado${skipNote}`
    : `App "${appKey.name}" vía ${result.provider || '?'}: fallo — ${result.error}${skipNote}`;
  await logActivity({
    type: 'email_send',
    detail,
    ip,
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });

  if (result.ok) {
    return NextResponse.json({
      ok: true,
      provider: result.provider,
      id: result.id,
      ...(result.skippedOptOut.length > 0 ? { skippedOptOut: result.skippedOptOut } : {}),
    });
  }
  return jsonError(result.error === NO_PROVIDER_ERROR ? 503 : 502, result.error);
}
