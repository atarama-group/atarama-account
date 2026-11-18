// PATCH /api/admin/deposits/[id] — revisar un comprobante externo (owner y
// admin). Dos decisiones:
//   { decision: "accept", amountCents: N }  → abona N céntimos por el LIBRO
//     (fila de recarga confirmada + saldo en la misma transacción) y el
//     ticket pasa a 'accepted';
//   { decision: "reject" }                  → el ticket pasa a 'rejected' sin
//     abonar nada (el usuario lo ve rechazado en su panel).
// Idempotente por diseño: el updateMany condicional pending→revisado hace
// que una segunda revisión (doble click, dos staff a la vez) responda 409
// SIN tocar el saldo. Cuerpo estricto: aceptar exige monto; rechazar no lo
// lleva.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, parseBody, jsonError } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { canManageUsers } from '@/lib/auth/roles';
import { depositReviewSchema } from '@/lib/auth/validation';
import { reviewDeposit } from '@/lib/deposits';
import { notify } from '@/lib/notify';
import { verifyStepUp } from '@/lib/stepup';

const LIMIT = 60; // anti abuso: margen para revisar en serie
const WINDOW_MS = 60 * 1000;

export async function PATCH(
  request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  const blocked = await guardApi(request, 'admin-deposit-review', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const actor = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (!actor) return jsonError(401, 'Sin sesión activa.');
  if (!canManageUsers(actor.role)) {
    return jsonError(403, 'Solo owner y admin revisan comprobantes.');
  }

  const body = await parseBody(request, depositReviewSchema);
  if (body instanceof NextResponse) return body;

  const { id } = await params;
  // Pre-chequeo BARATO antes del step-up: que un ticket inexistente o ya
  // revisado no le cueste al staff un código de recuperación. La carrera real
  // (dos staff a la vez) la sigue decidiendo reviewDeposit con el updateMany
  // condicional: este chequeo solo evita gastar el código en el caso obvio.
  const ticket = await db.depositTicket.findUnique({ where: { id }, select: { status: true, userId: true } });
  if (!ticket) return jsonError(404, 'Ese comprobante no existe.');
  if (ticket.status !== 'pending') {
    return jsonError(409, 'Ese comprobante ya fue revisado por otro miembro del staff.');
  }

  // Step-up del ACTOR: acreditar o rechazar DINERO con 2FA activa vuelve a
  // pedir el segundo factor (una sesión de staff robada no mueve saldos).
  const stepUp = await verifyStepUp(actor, body.code);
  if (!stepUp.ok) return jsonError(403, stepUp.error);

  const result = await reviewDeposit(
    id,
    body.decision,
    body.decision === 'accept' ? (body.amountCents ?? null) : null,
    actor.username,
    actor.id,
  );

  if (!result.ok) {
    if (result.code === 'not-found') return jsonError(404, result.error);
    if (result.code === 'already') return jsonError(409, result.error);
    return jsonError(500, result.error);
  }

  // Notificación de dinero (v6.9): el usuario debe enterarse de la revisión
  // de su comprobante — respeta User.notifyMoney y el opt-out (send.ts).
  if (body.decision === 'accept' && result.amountCents !== null) {
    void notify({
      userId: ticket.userId,
      kind: 'deposit_accepted',
      detail: `S/ ${(result.amountCents / 100).toFixed(2)} acreditados a tu saldo`,
    });
  } else {
    void notify({ userId: ticket.userId, kind: 'deposit_rejected' });
  }

  return NextResponse.json({
    ok: true,
    status: result.status,
    amountCents: result.amountCents,
    ...(result.balanceCents !== null ? { balanceCents: result.balanceCents } : {}),
  });
}
