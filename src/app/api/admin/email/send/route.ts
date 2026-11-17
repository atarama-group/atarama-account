// POST /api/admin/email/send — envío MANUAL desde Admin · Email (owner/admin).
// Un mensaje de prueba o una carta puntual, escrita a mano en el modal:
// valida la configuración de verdad (endpoint → sendEmail → proveedor) sin
// esperar a que una app hermana descubra un problema.
//
// El destinatario es UNO (esto no es una herramienta de mailing masivo: para
// eso están las apps con su clave y sus propios límites). El remitente es el
// de la configuración activa. El resultado queda en el historial del staff
// que lo mandó (email_send).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageConfig } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { sendEmail, NO_PROVIDER_ERROR } from '@/lib/email/send';

const LIMIT_SEND = 5; // manual: un par de pruebas por minuto sobran
const WINDOW_MS = 60 * 1000;
const MAX_TEXT = 20_000;
const MAX_HTML = 60_000;
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const bodySchema = z
  .strictObject({
    to: z.string().min(3).max(254),
    subject: z.string().min(1).max(200),
    text: z.string().max(MAX_TEXT).optional(),
    html: z.string().max(MAX_HTML).optional(),
  })
  .refine((b) => EMAIL_RE.test(b.to.trim()))
  .refine((b) => b.subject.trim().length > 0) // "   " no es un asunto
  .refine((b) => ((b.text ?? '') + (b.html ?? '')).trim().length > 0);

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-send', LIMIT_SEND, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true, role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageConfig(me.role)) {
    return jsonError(403, 'Solo el owner y los admins envían desde aquí.');
  }

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;

  const result = await sendEmail({
    to: [body.to.trim()],
    subject: body.subject,
    text: body.text,
    html: body.html,
  });

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: session.userId,
    type: 'email_send',
    detail: result.ok
      ? `Envío manual a ${body.to.trim()} vía ${result.provider} — enviado · ${activityDetail(describeUserAgent(userAgent), ip)}`
      : `Envío manual a ${body.to.trim()} — fallo: ${result.error}`,
    ip,
    userAgent,
  });

  if (result.ok) {
    return NextResponse.json({ ok: true, provider: result.provider, id: result.id });
  }
  return jsonError(result.error === NO_PROVIDER_ERROR ? 503 : 502, result.error);
}
