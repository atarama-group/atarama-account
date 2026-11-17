// PATCH /api/profile — el usuario edita SU correo visible.
//   email → correo de la cuenta ('' = quitarlo; único entre todas las cuentas)
// La unicidad del correo se comprueba aquí Y la respalda el índice único de la
// BD (P2002 → 409 claro). Cada cambio queda en el historial del propio usuario.
// El rol NO se toca aquí: lo asigna el staff desde Admin · Usuarios.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { profileUpdateSchema } from '@/lib/auth/validation';
import { logActivity } from '@/lib/auth/activity';
import { verifyStepUp } from '@/lib/stepup';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { newVerifyCode, VERIFY_TTL_MS } from '@/lib/auth/recovery';
import { sendEmail } from '@/lib/email/send';
import { corporateEmail } from '@/lib/email/templates';

const LIMIT = 20; // anti abuso
const WINDOW_MS = 60 * 1000;

/** Error 4xx con el campo implicado: la UI lo pinta bajo el input correcto. */
function fieldError(status: number, field: 'email', message: string): NextResponse {
  return NextResponse.json({ error: message, field }, { status });
}

export async function PATCH(request: NextRequest) {
  const blocked = await guardApi(request, 'profile-update', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      email: true,
      twoFactorEnabled: true,
      twoFactorSecret: true,
    },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, profileUpdateSchema);
  if (body instanceof NextResponse) return body;

  const data: { email?: string | null; emailVerifiedAt?: Date | null } = {};
  const changed: string[] = [];

  // ── Correo: '' = quitarlo; si se pone, único entre las demás cuentas ──────
  if (body.email !== undefined) {
    const email = body.email === '' ? null : body.email;
    if (email !== me.email) {
      if (email) {
        const taken = await db.user.findFirst({
          where: { email, id: { not: me.id } },
          select: { id: true },
        });
        if (taken) return fieldError(409, 'email', 'Ese correo ya está en otra cuenta.');
      }
      data.email = email;
      // Quitar el correo quita también su verificación; fijar uno nuevo la
      // invalida y arranca el flujo de verificación (más abajo).
      data.emailVerifiedAt = null;
      changed.push('correo');
    }
  }

  // El cliente solo envía cambios reales, pero por robustez: sin cambios, OK.
  if (changed.length === 0) {
    return NextResponse.json({ ok: true, user: { email: me.email } });
  }

  // Step-up: el correo ancla la identidad y la recuperación de la cuenta —
  // con 2FA activada, cambiarlo exige el segundo factor (TOTP o recuperación).
  const stepUp = await verifyStepUp(me, body.code);
  if (!stepUp.ok) return jsonError(403, stepUp.error);

  // Carrera: el índice único decide. P2002 → 409 claro por campo, nunca 500.
  let updated: { email: string | null };
  try {
    updated = await db.user.update({
      where: { id: me.id },
      data,
      select: { email: true },
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      return fieldError(409, 'email', 'Ese correo ya está en otra cuenta.');
    }
    throw error;
  }

  // ── Verificación del correo: sin ella no hay recuperación de cuenta ────────
  // Al FIJAR un correo (no al quitarlo) se invalida cualquier verificación
  // anterior y se envía un código de 6 dígitos a ESA dirección: la cuenta solo
  // queda recuperable cuando el usuario lo confirma (POST /api/profile/email/verify).
  // El código es un correo transaccional que el usuario acaba de pedir: sale
  // aunque tenga el opt-out activo (send.ts, bandera transactional).
  let codeSent = false;
  if (updated.email) {
    await db.user.update({ where: { id: me.id }, data: { emailVerifiedAt: null } });
    await db.emailVerificationToken.deleteMany({ where: { userId: me.id } });
    const { raw, hash } = newVerifyCode();
    await db.emailVerificationToken.create({
      data: {
        userId: me.id,
        email: updated.email,
        codeHash: hash,
        expiresAt: new Date(Date.now() + VERIFY_TTL_MS),
      },
    });
    const sent = await sendEmail({
      to: [updated.email],
      subject: 'Tu código de verificación de Atarama Account',
      ...corporateEmail({
        title: 'Verifica tu correo electrónico',
        intro:
          'Usa este código para confirmar tu correo y activar la recuperación de tu cuenta. Confírmalo en el panel, en Seguridad → Recuperación de cuenta:',
        code: raw,
        note: 'El código vence en 10 minutos y funciona una sola vez.',
        footer:
          'Si no fuiste tú, ignora este mensaje: tu correo no se verificará y puedes cambiarlo desde el panel cuando quieras.',
      }),
      transactional: true,
    });
    codeSent = sent.ok;
  }

  await logActivity({
    userId: me.id,
    type: 'profile_updated',
    detail: `Actualizaste ${changed.join(' y ')}`,
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });

  return NextResponse.json({ ok: true, user: updated, changed, codeSent });
}
