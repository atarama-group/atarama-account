// POST /api/auth/reset-password — canjea el token del enlace de recuperación
// por una contraseña nueva. Es la única puerta que cambia la contraseña SIN
// sesión: por eso el token es de un solo uso, expira a los 30 minutos y el
// canje se hace CON updateMany condicional (dos clicks simultáneos no pasan).
// Al éxito: cierra TODAS las sesiones de la cuenta (alguien con la vieja
// sesión queda fuera), borra el resto de tokens vivos y deja constancia en el
// historial. La 2FA NO se toca: quien la tenía activa sigue necesitando su
// segundo factor al volver a entrar.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { resetPasswordSchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { sha256 } from '@/lib/auth/recovery';
import { hashPassword } from '@/lib/auth/password';
import { passesRule } from '@/lib/auth/password-strength';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { clearAccountAttempts } from '@/lib/auth/rate-limit';

const LIMIT = 10;
const WINDOW_MS = 15 * 60 * 1000;
const BAD_TOKEN = 'El enlace no es válido o ya expiró. Pide otro desde «¿Olvidaste tu contraseña?».';

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'reset-password', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, resetPasswordSchema);
  if (body instanceof NextResponse) return body;

  const row = await db.passwordResetToken.findUnique({
    where: { tokenHash: sha256(body.token) },
    select: { id: true, userId: true },
  });
  if (!row) return jsonError(400, BAD_TOKEN);

  // Consumo ATÓMICO: solo si sigue vivo y sin vencer. Un doble submit (o dos
  // pestañas) ve el segundo count=0 y recibe el mismo mensaje.
  const consumed = await db.passwordResetToken.updateMany({
    where: { id: row.id, usedAt: null, expiresAt: { gt: new Date() } },
    data: { usedAt: new Date() },
  });
  if (consumed.count !== 1) return jsonError(400, BAD_TOKEN);

  const user = await db.user.findUnique({
    where: { id: row.userId },
    select: { username: true },
  });
  if (!user) return jsonError(400, BAD_TOKEN);

  // Misma regla que registro y cambio de contraseña (auditoría v6.4): la nueva
  // no puede contener el username. Sin ella, el enlace de recuperación permitía
  // fijar «juan123» como contraseña de la cuenta juan123.
  if (!passesRule('username', body.newPassword, user.username)) {
    return jsonError(400, 'La contraseña nueva no puede contener tu username.');
  }

  const passwordHash = await hashPassword(body.newPassword);
  await db.$transaction([
    db.user.update({ where: { id: row.userId }, data: { passwordHash } }),
    // Todas las sesiones, en todos los dispositivos: la contraseña nueva
    // arranca limpia (más fuerte que «cerrar las otras», que exige sesión).
    db.session.deleteMany({ where: { userId: row.userId } }),
    // Ningún otro enlace vivo de esta cuenta sobrevive al cambio.
    db.passwordResetToken.deleteMany({ where: { userId: row.userId } }),
  ]);

  // El contador de intentos de login de la cuenta, a cero: el usuario acaba de
  // demostrar que controla el correo, no es un atacante en fuerza bruta.
  await clearAccountAttempts(`login:${user.username}`).catch(() => undefined);

  await logActivity({
    userId: row.userId,
    type: 'password_reset',
    detail: 'Restableciste tu contraseña desde el enlace de recuperación (sesiones cerradas)',
    ip: clientIp(request), // mismo modelo de confianza XFF que el resto de rutas (v6.8)
    userAgent: request.headers.get('user-agent') ?? '',
  });
  // Aviso de seguridad (v6.9): siempre sale por correo, ni el opt-out lo apaga.
  void notify({ userId: row.userId, kind: 'password_reset_used' });

  return NextResponse.json({ ok: true });
}
