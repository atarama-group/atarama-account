// src/lib/deposits.ts — recarga EXTERNA por Yape/Plin: el usuario envía dinero
// al número del grupo desde su app de banco peruana y sube la foto del
// comprobante a su cuenta. Un owner/admin revisa la foto y al ACEPTAR abona el
// monto que decidió (por el libro, idéntico a una recarga confirmada). La foto
// vive en bytea — la BD es la única copia, sin buckets ni servicios externos.
import { db } from '@/lib/db';

export const DEPOSIT_IMAGE_MAX_BYTES = 5_000_000; // 5 MB por comprobante
export const DEPOSIT_DESCRIPTION_MAX = 300;
export const DEPOSIT_MAX_PENDING = 3; // por usuario: la cola no se satura
export const DEPOSIT_MIN_CENTS = 1;
export const DEPOSIT_MAX_CENTS = 500_000; // S/ 5 000, igual que la recarga MP

/** Número Yape/Plin del grupo. FUENTE: la fila única de DepositConfig (se
 *  edita desde Admin · Pagos); si el owner nunca guardó ahí, cae al respaldo
 *  del entorno (YAPE_PHONE) para no romper despliegues que solo tocaron el
 *  .env. Vacío = la función entera se desactiva (no se muestra la tarjeta ni
 *  se aceptan envíos). */
export async function externalDepositConfig() {
  const row = await db.depositConfig.findUnique({ where: { id: 'main' } }).catch(() => null);
  const phone = (row ? row.yapePhone : (process.env.YAPE_PHONE ?? '')).trim();
  return { enabled: phone !== '', phone, fromEnv: !row && phone !== '' };
}

/** El tipo REAL del archivo se decide por magic bytes, nunca por el
 *  Content-Type que declara el cliente (suplantación trivial). Solo fotos
 *  reales de celular: JPEG, PNG y WEBP. */
export function sniffImageMime(buf: Buffer): 'image/jpeg' | 'image/png' | 'image/webp' | null {
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => buf[i] === b)) return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

export type DepositReviewResult =
  | {
      ok: true;
      status: 'accepted' | 'rejected';
      amountCents: number | null;
      balanceCents: number | null;
      userId: string;
    }
  | { ok: false; error: string; code: 'not-found' | 'already' | 'db' };

/** Acepta o rechaza UN comprobante. La carrera entre dos staff se decide con
 *  el updateMany condicional (solo el que gana pending→revisado abona: el
 *  perdedor responde «ya revisado» y NUNCA duplica el crédito). El giro del
 *  ticket, la fila del LIBRO y el aviso a la cuenta van en la MISMA
 *  transacción interactiva: no existe estado a mitad de revisión. */
export async function reviewDeposit(
  ticketId: string,
  decision: 'accept' | 'reject',
  amountCents: number | null,
  reviewer: string,
  // v6.5: id del staff que revisa — la auditoría lo necesita como actorId
  // (el evento vive en el historial del USUARIO que subió el comprobante).
  reviewerId: string,
): Promise<DepositReviewResult> {
  const status = decision === 'accept' ? 'accepted' : 'rejected';
  try {
    return await db.$transaction(async (tx) => {
      const ticket = await tx.depositTicket.findUnique({
        where: { id: ticketId },
        select: { id: true, userId: true, status: true },
      });
      if (!ticket) return { ok: false, error: 'Ese comprobante no existe.', code: 'not-found' };

      const won = await tx.depositTicket.updateMany({
        where: { id: ticketId, status: 'pending' },
        data: {
          status,
          amountCents: decision === 'accept' ? amountCents : null,
          reviewedBy: reviewer,
          reviewedAt: new Date(),
        },
      });
      if (won.count === 0) {
        return { ok: false, error: 'Ese comprobante ya fue revisado.', code: 'already' };
      }

      if (decision === 'reject') {
        await tx.activityLog.create({
          data: {
            admin: true,
            actorId: reviewerId,
            userId: ticket.userId,
            type: 'credit_deposit',
            detail: `El staff @${reviewer} rechazó tu comprobante externo: no se acreditó nada`,
          },
        });
        return { ok: true, status, amountCents: null, balanceCents: null, userId: ticket.userId };
      }

      // ── Accept: el abono es UNA fila de recarga confirmada en el libro ─────
      const cents = amountCents ?? 0;
      const acc = await tx.creditAccount.upsert({
        where: { userId: ticket.userId },
        create: { userId: ticket.userId, balanceCents: cents },
        update: { balanceCents: { increment: cents } },
      });
      await tx.creditTransaction.create({
        data: {
          userId: ticket.userId,
          type: 'recharge',
          status: 'confirmed',
          amountCents: cents,
          sourceApp: 'Recarga externa (Yape/Plin)',
          externalReference: `yape-deposit:${ticketId}`, // única por ticket: replay imposible
          detail: `Depósito externo aceptado por @${reviewer}`,
          confirmedAt: new Date(),
        },
      });
      await tx.activityLog.create({
        data: {
          admin: true,
          actorId: reviewerId,
          userId: ticket.userId,
          type: 'credit_deposit',
          detail: `El staff @${reviewer} aprobó tu depósito externo: + S/ ${(cents / 100).toFixed(2)}`,
        },
      });
      return { ok: true, status, amountCents: cents, balanceCents: acc.balanceCents, userId: ticket.userId };
    });
  } catch (error) {
    // P2002 de externalReference única: otro staff abonó ESTE ticket primero.
    if ((error as { code?: string }).code === 'P2002') {
      return { ok: false, error: 'Ese comprobante ya fue revisado.', code: 'already' };
    }
    return { ok: false, error: 'No se pudo revisar el comprobante.', code: 'db' };
  }
}
