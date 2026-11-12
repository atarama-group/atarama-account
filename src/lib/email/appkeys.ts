// Atarama Account — claves de envío para las apps hermanas (lado servidor).
//
// Atarama Account es el mailer central del grupo: las demás apps llaman a
// POST /api/email/send con su clave en el header `Authorization: Bearer`.
// Reglas de seguridad:
//   · La clave CRUDA (atma_…, 43 chars aleatorios de 32 bytes) se genera aquí
//     y se muestra UNA sola vez al crearla. En la BD solo vive su hash SHA-256
//     (keyHash, como RecoveryCode) y un prefijo legible (keyPrefix) para
//     reconocerla en la UI: un dump de la BD no entrega claves válidas.
//   · La verificación busca POR HASH en el índice único: no hay comparación de
//     secretos en memoria y el índice hace la búsqueda tiempo constante.
//   · Una clave revocada (revokedAt) se rechaza igual que una inexistente:
//     mismo 401, sin filtrar estado.
//   · cada uso actualiza lastUsedAt (best-effort) para detectar claves muertas.
import { createHash, randomBytes } from 'crypto';
import { db } from '@/lib/db';

export const KEY_PREFIX = 'atma_';
const MIN_KEY_LENGTH = KEY_PREFIX.length + 20; // rechaza truncados/basura pronto
const MAX_KEYS = 20; // techo duro: el panel no es un generador ilimitado

// Unicode (\p{L}\p{N}): nombres reales como "Gestión Web" o "CRM Año".
// Exportado: la MISMA regla gobierna el nombre de las apps en Admin ·
// Aplicaciones (el nombre de la app es el nombre de su clave de email).
export const NAME_RE = /^[\p{L}\p{N}][\p{L}\p{N} ._-]{1,63}$/u;

export interface EmailAppKeyView {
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
export async function listAppKeys(): Promise<EmailAppKeyView[]> {
  const rows = await db.emailAppKey.findMany({ orderBy: { createdAt: 'desc' } });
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

export type CreateKeyResult =
  | { ok: true; /** La clave cruda: SOLO vive en esta respuesta. */ key: string; keys: EmailAppKeyView[] }
  | { ok: false; error: string };

/** Crea una clave para una app. El nombre la identifica ("Tienda Web"). */
export async function createAppKey(name: unknown, createdBy: string): Promise<CreateKeyResult> {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!NAME_RE.test(clean)) {
    return { ok: false, error: 'Nombre inválido: 2-64 caracteres (letras, números, espacio, punto, guion).' };
  }
  const count = await db.emailAppKey.count();
  if (count >= MAX_KEYS) {
    return { ok: false, error: `Ya hay ${MAX_KEYS} claves: revoca alguna que no uses.` };
  }
  const raw = KEY_PREFIX + randomBytes(32).toString('base64url');
  try {
    const row = await db.emailAppKey.create({
      data: {
        name: clean,
        keyHash: hashKey(raw),
        keyPrefix: raw.slice(0, KEY_PREFIX.length + 8),
        createdBy,
      },
    });
    return { ok: true, key: raw, keys: await listAppKeys() };
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'P2002') return { ok: false, error: 'Ya existe una clave con ese nombre.' };
    throw error;
  }
}

/** Revoca una clave activa. Devuelve su nombre (para el historial) o null. */
export async function revokeAppKey(id: unknown): Promise<{ ok: true; name: string } | { ok: false }> {
  if (typeof id !== 'string' || id.length < 6 || id.length > 64) return { ok: false };
  const res = await db.emailAppKey.updateMany({
    where: { id, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  if (res.count === 0) return { ok: false };
  const row = await db.emailAppKey.findUnique({ where: { id }, select: { name: true } });
  return { ok: true, name: row?.name ?? '' };
}

/** Verifica la clave que trae una petición de app. null = inválida/revocada
 *  (el endpoint responde el MISMO 401 en ambos casos). */
export async function verifyAppKey(raw: unknown): Promise<{ id: string; name: string } | null> {
  if (typeof raw !== 'string') return null;
  if (!raw.startsWith(KEY_PREFIX) || raw.length < MIN_KEY_LENGTH || raw.length > 128) return null;
  const row = await db.emailAppKey.findUnique({ where: { keyHash: hashKey(raw) } });
  if (!row || row.revokedAt) return null;
  try {
    await db.emailAppKey.update({ where: { id: row.id }, data: { lastUsedAt: new Date() } });
  } catch {
    // el sello de uso es best-effort: nunca bloquea el envío
  }
  return { id: row.id, name: row.name };
}
