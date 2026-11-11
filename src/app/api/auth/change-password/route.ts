// POST /api/auth/change-password — cambia la contraseña de la sesión activa.
// Requiere contraseña actual correcta (anti-tomacuentas) y la nueva vale las
// mismas reglas que en el registro (password-strength.ts).
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { DUMMY_HASH, hashPassword, verifyPassword } from '@/lib/auth/password';
import { changePasswordSchema } from '@/lib/auth/validation';
import { passesRule } from '@/lib/auth/password-strength';
import { guardApi, parseBody, jsonError } from '@/lib/auth/guard';

// Anti abuso: máx. 5 intentos por IP cada 10 minutos (frena fuerza bruta sobre
// la contraseña actual).
const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = guardApi(request, 'change-password', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const userId = await getSessionUserId();
  if (!userId) return jsonError(401, 'Necesitas una sesión activa.');

  const body = await parseBody(request, changePasswordSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({ where: { id: userId } });

  // Tiempo constante aunque la cuenta no exista (patrón del login).
  const currentOk = await verifyPassword(
    body.currentPassword,
    user?.passwordHash ?? DUMMY_HASH,
  );
  if (!user || !currentOk) return jsonError(400, 'La contraseña actual no es correcta.');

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

  return NextResponse.json({ ok: true }); // la sesión sigue válida (el JWT no depende del hash)
}
