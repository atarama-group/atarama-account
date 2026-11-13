// Atarama Account — claves de COBRO para las apps hermanas (lado servidor).
//
// Espejo exacto de lib/email/appkeys: Atarama Account es el cobrador central
// del grupo; las demás apps llaman a POST /api/payments con su clave en el
// header `Authorization: Bearer`. Reglas idénticas:
//   · La clave CRUDA (atpa_…, 43 chars aleatorios de 32 bytes) se genera aquí
//     y se muestra UNA sola vez al crearla. En la BD solo vive su hash SHA-256
//     y un prefijo legible: un dump de la BD no entrega claves válidas.
//   · La verificación busca POR HASH en el índice único (tiempo constante).
//   · Una clave revocada se rechaza igual que una inexistente: mismo 401.
//   · Cada uso actualiza lastUsedAt (best-effort) para detectar claves muertas.
import { createHash, randomBytes } from 'crypto';
import { db } from '@/lib/db';

export const KEY_PREFIX = 'atpa_';
const MIN_KEY_LENGTH = KEY_PREFIX.length + 20;
const MAX_KEYS = 20;

// La MISMA regla de nombre que las apps y sus claves de email.
export const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,63}$/u;

export interface PaymentAppKeyView {
  id: string;
  name: string;
  keyPrefix: string;
  createdBy: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

const hashKey = (raw: string): string =>
  createHash('sha256').update(raw, 'utf8').digest('hex');

/** Lista las claves para la UI: nunca la cruda (no existe ya) ni el hash. */
export async function listPaymentKeys(): Promise<PaymentAppKeyView[]> {
  const rows = await db.paymentAppKey.findMany({ orderBy: { createdAt: 'desc' } });
  return rows.map((r) => ({
    id: r.id,
    name: r.name,
    keyPrefix: r.keyPrefix,
    createdBy: r.createdBy,
    lastUsedAt: r.lastUsedAt?.toISOString() ?? null,
    revokedAt: r.revokedAt?.toISOString() ?? null,
    createdAt: r.createdAt.toISOString(),
  }));
}

/** Verifica la clave que trae una petición de app. null = inválida/revocada
 *  (el endpoint responde el MISMO 401 en ambos casos). */
export async function verifyPaymentKey(raw: unknown): Promise<{ id: string; name: string } | null> {
  if (typeof raw !== 'string') return null;
  if (!raw.startsWith(KEY_PREFIX) || raw.length < MIN_KEY_LENGTH || raw.length > 128) return null;
  const row = await db.paymentAppKey.findUnique({ where: { keyHash: hashKey(raw) } });
  if (!row || row.revokedAt) return null;
  try {
    await db.paymentAppKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  } catch {
    // el sello de uso es best-effort: nunca bloquea el cobro
  }
  return { id: row.id, name: row.name };
}
