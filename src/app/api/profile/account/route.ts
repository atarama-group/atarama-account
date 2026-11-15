// DELETE /api/profile/account — ELIMINAR LA PROPIA CUENTA (Zona de peligro).
// Borra TODO rastro de la persona: usuario (con su foto y contraseña), saldo
// y libro de créditos, comprobantes externos con su imagen, códigos de
// recuperación, historial de actividad y TODAS sus sesiones y accesos a las
// apps hermanas. No hay vuelta atrás: el saldo NO se reembolsa.
//
// Candados, del más barato al más caro:
//   1. rol: un owner/admin NO puede eliminar su cuenta desde el panel (quien
//      administra el grupo no se autodesaparece; se cambia de rol primero);
//   2. contraseña actual correcta (anti-tomacuentas, tiempo constante);
//   3. step-up: con 2FA activa, el segundo factor (TOTP o recuperación) — la
//      acción más sensible de todo el sistema, según docs/2fa-acciones-sensibles.md.
// La eliminación va en UNA transacción: o desaparece todo o nada.
// El usuario borrado no puede dejar constancia en su propio historial (deja
// de existir): el borrado MISMO es el registro.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession, destroySession } from '@/lib/auth/session';
import { DUMMY_HASH, verifyPassword } from '@/lib/auth/password';
import { accountDeleteSchema } from '@/lib/auth/validation';
import { verifyStepUp } from '@/lib/stepup';
import { guardApi, parseBody, jsonError } from '@/lib/auth/guard';

const LIMIT = 10; // anti abuso: margen para reintentos legítimos de un usuario
// nervioso; un borrador de cuentas no llega ni cerca (la cuenta desaparece al
// primer éxito, así que la ventana de 10 minutos prácticamente nunca se llena).
const WINDOW_MS = 10 * 60 * 1000;

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'account-delete', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, accountDeleteSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      username: true,
      role: true,
      passwordHash: true,
      twoFactorEnabled: true,
      twoFactorSecret: true,
    },
  });
  if (!user) return jsonError(401, 'Sin sesión activa.');
  if (user.role === 'owner' || user.role === 'admin') {
    return jsonError(
      403,
      'Un owner o admin no puede eliminar su cuenta desde el panel: cambia tu rol primero o usa otra cuenta de staff.',
    );
  }

  // Reautenticación por contraseña (patrón de Google: la sesión viva no basta).
  const passwordOk = await verifyPassword(body.password, user.passwordHash ?? DUMMY_HASH);
  if (!passwordOk) return jsonError(400, 'La contraseña no es correcta.');

  // La acción más sensible del sistema: con 2FA, código TOTP o de recuperación.
  const stepUp = await verifyStepUp(user, body.code);
  if (!stepUp.ok) return jsonError(403, stepUp.error);

  // TODO el rastro de la persona, en una sola transacción atómica:
  // soporte: los mensajes cuelgan del ticket (sin relación con User), así que
  // primero se reúnen los ids para purgar conversaciones Y adjuntos bytea.
  const ticketIds = (
    await db.supportTicket.findMany({ where: { userId: user.id }, select: { id: true } })
  ).map((t) => t.id);
  await db.$transaction([
    // dinero y su libro
    db.depositTicket.deleteMany({ where: { userId: user.id } }), // comprobantes + imagen bytea
    db.creditTransaction.deleteMany({ where: { userId: user.id } }),
    db.creditAccount.deleteMany({ where: { userId: user.id } }),
    // soporte: conversaciones con el staff y sus adjuntos (fotos/PDF bytea)
    db.supportMessage.deleteMany({ where: { ticketId: { in: ticketIds } } }),
    db.supportTicket.deleteMany({ where: { userId: user.id } }),
    // acceso y seguridad
    db.recoveryCode.deleteMany({ where: { userId: user.id } }),
    db.session.deleteMany({ where: { userId: user.id } }), // todas las sesiones, en todos los dispositivos
    // apps hermanas (OIDC): códigos, tokens y consentimientos pendientes
    db.oidcToken.deleteMany({ where: { userId: user.id } }),
    db.oidcCode.deleteMany({ where: { userId: user.id } }),
    db.oidcAuthorization.deleteMany({ where: { userId: user.id } }),
    // su historial de actividad (borrar el rastro ES el propósito aquí)
    db.activityLog.deleteMany({ where: { userId: user.id } }),
    // al final, la persona (foto y credenciales mueren con la fila)
    db.user.delete({ where: { id: user.id } }),
  ]);

  // La cookie apunta a una sesión borrada: se limpia ya.
  await destroySession();

  return NextResponse.json({ ok: true, deleted: user.username });
}
