// GET  /api/account/email-optout — estado actual del bloqueo de correos.
// POST /api/account/email-optout — activa/desactiva { optOut: boolean }.
//
// Con opt-out activo, NINGÚN correo sale de Atarama Account hacia este
// usuario: el filtro central vive en send.ts (src/lib/email) y aplica a las
// apps hermanas y al botón manual del staff por igual. Cada cambio queda en
// el historial de actividad de la propia cuenta.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';

const LIMIT = 12;
const WINDOW_MS = 60 * 1000;

async function state(userId: string) {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { emailOptOut: true, emailOptOutAt: true },
  });
  return { emailOptOut: u?.emailOptOut ?? false, emailOptOutAt: u?.emailOptOutAt ?? null };
}

export async function GET(request: NextRequest) {
  // v6.8: lectura sin límite hasta ahora — misma tasa que el POST.
  const blocked = await guardApi(request, 'account-email-optout-get', LIMIT, WINDOW_MS);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  return NextResponse.json(await state(session.userId));
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'account-email-optout', LIMIT, WINDOW_MS);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, 'Cuerpo JSON inválido.');
  }
  const parsed = z.strictObject({ optOut: z.boolean() }).safeParse(raw);
  if (!parsed.success) return jsonError(400, 'Datos inválidos.');
  const optOut = parsed.data.optOut;

  await db.user.update({
    where: { id: session.userId },
    data: { emailOptOut: optOut, emailOptOutAt: optOut ? new Date() : null },
  });
  await logActivity({
    userId: session.userId,
    type: 'email_optout',
    detail: optOut
      ? 'Activaste el bloqueo de correos: Atarama Account y las apps del grupo no te enviarán NINGÚN correo'
      : 'Desactivaste el bloqueo de correos: vuelves a recibirlos',
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  return NextResponse.json(await state(session.userId));
}
