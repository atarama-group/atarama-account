// POST /api/auth/change-password — cambia la contraseña de la sesión activa.
// Requiere contraseña actual correcta (anti-tomacuentas), la nueva vale las
// mismas reglas que en el registro (password-strength.ts) y, al terminar,
// CIERRA TODAS LAS DEMÁS SESIONES (patrón universal: si te robaron una
// sesión, cambiar la contraseña la expulsa). La sesión actual sigue viva.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { revokeOtherDbSessions } from '@/lib/auth/db-session';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { describeUserAgent } from '@/lib/user-agent';
import { DUMMY_HASH, hashPassword, verifyPassword } from '@/lib/auth/password';
import { changePasswordSchema } from '@/lib/auth/validation';
import { passesRule } from '@/lib/auth/password-strength';
import { verifyStepUp } from '@/lib/stepup';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

// Anti abuso: máx. 5 intentos por IP cada 10 minutos (frena fuerza bruta sobre
// la contraseña actual).
const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'change-password', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Necesitas una sesión activa.');

  const body = await parseBody(request, changePasswordSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({ where: { id: session.userId } });

  // Tiempo constante aunque la cuenta no exista (patrón del login).
  const currentOk = await verifyPassword(
    body.currentPassword,
    user?.passwordHash ?? DUMMY_HASH,
  );
  if (!user || !currentOk) return jsonError(400, 'La contraseña actual no es correcta.');

  // Step-up: con 2FA activada, cambiar credenciales vuelve a pedir el segundo
  // factor (TOTP o código de recuperación) — una sesión robada no basta.
  const stepUp = await verifyStepUp(user, body.code);
  if (!stepUp.ok) return jsonError(403, stepUp.error);

  // La nueva no puede contener el username (misma regla que en el registro).
  if (!passesRule('username', body.newPassword, user.username)) {
    return jsonError(400, 'La contraseña nueva no puede contener tu username.');
  }

  // Ni repetir la actual (aunque cumpla las reglas).
  if (await verifyPassword(body.newPassword, user.passwordHash)) {
    return jsonError(400, 'La contraseña nueva debe ser distinta de la actual.');
  }

  await db.user.update({
    where: { id: user.id },
    data: { passwordHash: await hashPassword(body.newPassword) },
  });

  // Fuera las demás sesiones: la de este dispositivo continúa.
  const closed = await revokeOtherDbSessions(user.id, session.jti);
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: user.id,
    type: 'password_changed',
    detail:
      closed > 0
        ? `Contraseña cambiada · ${closed} ${closed === 1 ? 'sesión cerrada' : 'sesiones cerradas'} en otros dispositivos`
        : activityDetail(describeUserAgent(userAgent), ip),
    ip,
    userAgent,
  });
  // Aviso de seguridad (v6.9): siempre sale por correo, ni el opt-out lo apaga.
  void notify({ userId: user.id, kind: 'password_changed' });

  return NextResponse.json({ ok: true }); // la sesión sigue válida (el JWT no depende del hash)
}
