// Atarama Account — envío REAL de correo: el ÚNICO punto que habla con el
// proveedor activo (Resend → Brevo → SMTP genérico, según cuál esté activo).
//
// Lo usan DOS entradas: /api/email/send (las apps hermanas, con su clave de
// API) y /api/admin/email/send (el botón manual del staff). Quien llama ya
// habrá autenticado, limitado y validado; aquí solo queda hablar con ese
// proveedor y devolver el resultado.
//
//   · Nunca lanza: devuelve ok/false con un error TRUNCADO y sin secretos (los
//     cuerpos de error de Resend/Brevo no repiten la API key, y por si acaso
//     jamás interpolamos las variables de configuración en los mensajes).
//   · Timeout de 15 s en todo (fetch con AbortSignal, SMTP con sus timeouts):
//     una app hermana nunca se queda colgada esperando.
//   · El asunto se limpia de CR/LF (defensa en profundidad contra inyección de
//     cabeceras; las APIs y nodemailer ya toman los campos por separado).
//   · El remitente SIEMPRE es el de la configuración: las apps no pueden
//     suplantarlo (no aceptamos `from`).
import { db } from '@/lib/db';
import { openSecret } from '@/lib/auth/secret-box';
import { envProvider } from './env-credentials';
import type { EmailProviderId } from './providers';
import type { EmailValues } from './config';

export interface SendEmailInput {
  to: string[];
  subject: string;
  text?: string;
  html?: string;
  replyTo?: string;
  /** Correos que el PROPIO usuario acaba de pedir: el enlace de recuperación
   *  de contraseña y el código que verifica su propio correo. El opt-out
   *  silencia avisos y correos de las apps hermanas — no una acción que el
   *  usuario mismo solicitó (bloquear su reset sería bloquearlo a él).
   *  v6.9: también la respuesta formal del Libro de Reclamaciones al correo
   *  que el CONSUMIDOR dejó en la hoja (deber del Reglamento D.S. 011-2011;
   *  el destinatario pidió ese canal al reclamar). Documentado en docs/ y en
   *  el informe: el filtro sigue siendo único; esta bandera lo salta SOLO
   *  para estas plantillas del sistema. */
  transactional?: boolean;
}

export type SendEmailResult =
  | { ok: true; provider: EmailProviderId; id: string; skippedOptOut: string[] }
  | { ok: false; provider: EmailProviderId | ''; error: string; skippedOptOut: string[] };

const TIMEOUT_MS = 15_000;

export const NO_PROVIDER_ERROR = 'El servicio de envío no está configurado todavía.';

/** Proveedor ACTIVO con sus variables descifradas. Primero la BD (Admin ·
 *  Email, el proveedor marcado como activo); si no hay — o el blob es
 *  ilegible por una rotación de AUTH_SECRET — se cae al ENTORNO (.env). */
async function activeProvider(): Promise<{
  id: EmailProviderId;
  values: EmailValues;
} | null> {
  const row = await db.emailConfig.findFirst({ where: { active: true } });
  if (row) {
    try {
      const parsed: unknown = JSON.parse(openSecret(row.dataEnc));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { id: row.provider as EmailProviderId, values: parsed as EmailValues };
      }
    } catch {
      // blob corrupto o AUTH_SECRET rotado: cae al entorno si existe
    }
  }
  return envProvider();
}

/** Asunto sin saltos de línea y con tope duro. */
function cleanSubject(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').trim().slice(0, 200);
}

/** Nombre del remitente saneado: sin saltos (inyección de cabeceras en SMTP)
 *  ni comillas/contrabarras (romperían el sobre «"Name" <email>»). Aplica a
 *  los TRES proveedores: lo que se guardó en la configuración se limpia aquí,
 *  en el último sitio antes de salir. */
function cleanName(v: unknown): string {
  return String(v ?? '')
    .replace(/[\r\n]+/g, ' ')
    .replace(/["\\]/g, '')
    .trim()
    .slice(0, 100);
}

type WireResult = { id: string } | { error: string };

async function sendResend(v: EmailValues, input: SendEmailInput): Promise<WireResult> {
  const name = cleanName(v.fromName);
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${String(v.apiKey)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      from: name ? `${name} <${String(v.fromEmail)}>` : String(v.fromEmail),
      to: input.to,
      subject: input.subject,
      ...(input.text ? { text: input.text } : {}),
      ...(input.html ? { html: input.html } : {}),
      ...(input.replyTo ? { reply_to: input.replyTo } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return { error: `Resend respondió ${res.status}${body ? `: ${body.slice(0, 200)}` : ''}` };
  }
  const data = (await res.json().catch(() => ({}))) as { id?: string };
  return { id: String(data.id ?? '') };
}

async function sendBrevo(v: EmailValues, input: SendEmailInput): Promise<WireResult> {
  const name = cleanName(v.fromName);
  const res = await fetch('https://api.brevo.com/v3/smtp/email', {
    method: 'POST',
    headers: {
      'api-key': String(v.apiKey),
      'Content-Type': 'application/json',
      accept: 'application/json',
    },
    body: JSON.stringify({
      sender: {
        email: String(v.fromEmail),
        ...(name ? { name } : {}),
      },
      to: input.to.map((email) => ({ email })),
      subject: input.subject,
      ...(input.text ? { textContent: input.text } : {}),
      ...(input.html ? { htmlContent: input.html } : {}),
      ...(input.replyTo ? { replyTo: { email: input.replyTo } } : {}),
    }),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    return { error: `Brevo respondió ${res.status}${body ? `: ${body.slice(0, 200)}` : ''}` };
  }
  const data = (await res.json().catch(() => ({}))) as { messageId?: string };
  return { id: String(data.messageId ?? '') };
}

async function sendSmtp(v: EmailValues, input: SendEmailInput): Promise<WireResult> {
  // Import dinámico: nodemailer (CJS con requires dinámicos) solo se carga si
  // de verdad se envía por SMTP — y queda fuera del bundle del resto.
  const nodemailer = await import('nodemailer');
  const transport = nodemailer.createTransport({
    host: String(v.host),
    port: Number(v.port) || 587,
    secure: v.secure === true,
    auth: { user: String(v.username), pass: String(v.password) },
    connectionTimeout: TIMEOUT_MS,
    greetingTimeout: TIMEOUT_MS,
    socketTimeout: TIMEOUT_MS * 2,
  });
  const name = cleanName(v.fromName);
  const info = await transport.sendMail({
    from: name ? `"${name}" <${String(v.fromEmail)}>` : String(v.fromEmail),
    to: input.to.join(', '),
    subject: input.subject,
    ...(input.text ? { text: input.text } : {}),
    ...(input.html ? { html: input.html } : {}),
    ...(input.replyTo ? { replyTo: input.replyTo } : {}),
  });
  return { id: String(info.messageId ?? '') };
}

/** Envía con el proveedor activo. Jamás lanza; el error ya viene truncado y
 *  sin secretos para poder devolverse tal cual a quien pidió el envío. */
export async function sendEmail(input: SendEmailInput): Promise<SendEmailResult> {
  // ── FILTRO DE OPT-OUT (hallazgo v5.6) ─────────────────────────────────────
  // Este es el ÚNICO punto de paso de todo el correo del sistema: aquí se
  // quitan las direcciones de usuarios con emailOptOut ANTES de tocar el
  // proveedor. Ninguna ruta (ni las apps hermanas, ni el botón del staff)
  // puede saltárselo — EXCEPTO los correos TRANSACCIONALES que el propio
  // usuario pidió (bandera `transactional`: reset de contraseña y código de
  // verificación de su correo; ver comentario en SendEmailInput).
  let to = input.to;
  const skippedOptOut: string[] = [];
  if (!input.transactional) {
    const toLower = input.to.map((e) => e.toLowerCase());
    const optedOut = new Set(
      (
        await db.user.findMany({
          where: { email: { in: toLower }, emailOptOut: true },
          select: { email: true },
        })
      ).map((u) => u.email ?? ''),
    );
    skippedOptOut.push(...input.to.filter((e, i) => e !== '' && optedOut.has(toLower[i])));
    if (input.to.length > 0 && skippedOptOut.length === input.to.length) {
      return {
        ok: false,
        provider: '',
        error: 'El destinatario tiene los correos desactivados (opt-out del usuario).',
        skippedOptOut,
      };
    }
    to = input.to.filter((e, i) => !optedOut.has(toLower[i]));
  }

  const active = await activeProvider();
  if (!active) return { ok: false, provider: '', error: NO_PROVIDER_ERROR, skippedOptOut };

  const subject = cleanSubject(input.subject);
  if (!subject) return { ok: false, provider: active.id, error: 'El asunto quedó vacío.', skippedOptOut };
  if (to.length === 0) {
    return { ok: false, provider: active.id, error: 'Falta el destinatario.', skippedOptOut };
  }

  const payload = { ...input, to, subject };
  try {
    const wire =
      active.id === 'resend'
        ? await sendResend(active.values, payload)
        : active.id === 'brevo'
          ? await sendBrevo(active.values, payload)
          : await sendSmtp(active.values, payload);
    if ('error' in wire)
      return { ok: false, provider: active.id, error: wire.error, skippedOptOut };
    return { ok: true, provider: active.id, id: wire.id, skippedOptOut };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      provider: active.id,
      error: `Fallo de red o del proveedor: ${msg.slice(0, 200)}`,
      skippedOptOut,
    };
  }
}
