// POST /api/profile/email/verify — confirma el código de 6 dígitos que llegó
// al correo del usuario y deja ese correo VERIFICADO (emailVerifiedAt). Solo
// un correo verificado recibe enlaces de recuperación de contraseña, así que
// este es el paso que «enciende» la recuperación de la cuenta.
//
// El código se busca contra el correo ACTUAL de la cuenta (el candidato al que
// se envió): si el usuario cambia su correo antes de confirmar, el código
// anterior muere solo — cada código valida exactamente la dirección a la que
// se envió. Igual que los tokens de reset: hash SHA-256, un solo uso, TTL.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { emailVerifySchema } from '@/lib/auth/validation';
import { getSession } from '@/lib/auth/session';
import { guardApi, parseBody, jsonError } from '@/lib/auth/guard';
import { sha256, VERIFY_TTL_MS } from '@/lib/auth/recovery';
import { logActivity } from '@/lib/auth/activity';

const LIMIT = 10;
const WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'email-verify', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, emailVerifySchema);
  if (body instanceof NextResponse) return body;

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { email: true, emailVerifiedAt: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!me.email) return jsonError(400, 'Primero agrega tu correo en Seguridad.');
  if (me.emailVerifiedAt) return NextResponse.json({ ok: true, alreadyVerified: true });

  const row = await db.emailVerificationToken.findFirst({
    where: {
      userId: session.userId,
      email: me.email,
      usedAt: null,
      expiresAt: { gt: new Date() },
    },
    orderBy: { createdAt: 'desc' },
    select: { id: true, codeHash: true },
  });

  if (!row || row.codeHash !== sha256(body.code)) {
    return jsonError(400, 'El código no es correcto o ya expiró. Pide uno nuevo.');
  }

  await db.$transaction([
    db.user.update({ where: { id: session.userId }, data: { emailVerifiedAt: new Date() } }),
    db.emailVerificationToken.update({ where: { id: row.id }, data: { usedAt: new Date() } }),
  ]);

  await logActivity({
    userId: session.userId,
    type: 'email_verified',
    detail: 'Verificaste tu correo: la recuperación de cuenta está activa',
    ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '',
    userAgent: request.headers.get('user-agent') ?? '',
  });

  // Limpieza best-effort de códigos viejos (usados o vencidos hace +24 h).
  db.emailVerificationToken
    .deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { lt: new Date(Date.now() - VERIFY_TTL_MS * 144) } }] } })
    .catch(() => undefined);

  return NextResponse.json({ ok: true, email: me.email });
}
