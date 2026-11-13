// Atarama Account — registro de apps hermanas (Admin · Aplicaciones).
//
// Una app registrada = un cliente OIDC (para iniciar sesión con Atarama
// Account) + SU clave de correo (POST /api/email/send) + SU clave de cobro
// (POST /api/payments, enlaces de pago en dólares vía MercadoPago), creadas
// automáticamente en la misma transacción: el owner registra una app y ya
// puede autenticar usuarios, enviar correo y cobrar. El client_secret y las
// dos claves son secretos de un solo vistazo: la BD guarda solo hashes SHA-256.
import { createHash, randomBytes } from 'crypto';
import { timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { NAME_RE } from '@/lib/email/appkeys';

export const CLIENT_ID_PREFIX = 'app_';
const SECRET_PREFIX = 'acs_';
const MAX_APPS = 20;
const MAX_URIS = 10;
const MAX_URI_LENGTH = 300;

const sha256 = (raw: string): string =>
  createHash('sha256').update(raw, 'utf8').digest('hex');

/** URL de retorno EXACTA: https (o http SOLO en localhost para desarrollo),
 *  sin fragmento (#) ni espacios. El authorize solo redirige a una URI
 *  registrada al dedo — es la defensa contra redirects maliciosos. */
export function isValidRedirectUri(uri: string): boolean {
  try {
    const url = new URL(uri);
    if (uri.includes('#') || /\s/.test(uri)) return false;
    const isLocal = url.hostname === 'localhost' || url.hostname === '127.0.0.1';
    return url.protocol === 'https:' || (url.protocol === 'http:' && isLocal);
  } catch {
    return false;
  }
}

export interface OidcAppView {
  id: string;
  name: string;
  clientId: string;
  redirectUris: string[];
  createdBy: string;
  lastAuthAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  emailKey: {
    id: string;
    keyPrefix: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
  } | null;
  paymentKey: {
    id: string;
    keyPrefix: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
  } | null;
}

/** Lista las apps con SUS claves enlazadas (email y pagos). NUNCA secretos. */
export async function listApps(): Promise<OidcAppView[]> {
  const rows = await db.oidcClient.findMany({ orderBy: { createdAt: 'desc' } });
  const keys = await db.emailAppKey.findMany({
    where: { oidcClientId: { not: null } },
  });
  const payKeys = await db.paymentAppKey.findMany({
    where: { oidcClientId: { not: null } },
  });
  const byClient = new Map(keys.map((k) => [k.oidcClientId as string, k]));
  const payByClient = new Map(payKeys.map((k) => [k.oidcClientId as string, k]));
  const keyView = (k?: (typeof keys)[number]) =>
    k
      ? {
          id: k.id,
          keyPrefix: k.keyPrefix,
          lastUsedAt: k.lastUsedAt?.toISOString() ?? null,
          revokedAt: k.revokedAt?.toISOString() ?? null,
        }
      : null;
  return rows.map((r) => {
    const key = byClient.get(r.clientId);
    const payKey = payByClient.get(r.clientId);
    return {
      id: r.id,
      name: r.name,
      clientId: r.clientId,
      redirectUris: safeParseUris(r.redirectUris),
      createdBy: r.createdBy,
      lastAuthAt: r.lastAuthAt?.toISOString() ?? null,
      revokedAt: r.revokedAt?.toISOString() ?? null,
      createdAt: r.createdAt.toISOString(),
      emailKey: keyView(key),
      paymentKey: keyView(payKey),
    };
  });
}

function safeParseUris(json: string): string[] {
  try {
    const parsed: unknown = JSON.parse(json);
    return Array.isArray(parsed) ? parsed.filter((u): u is string => typeof u === 'string') : [];
  } catch {
    return [];
  }
}

export type RegisterResult =
  | {
      ok: true;
      /** client_secret crudo: SOLO vive en esta respuesta. */
      clientSecret: string;
      /** Clave de email cruda: SOLO vive en esta respuesta. */
      emailKey: string;
      /** Clave de cobro cruda (MercadoPago centralizado): UNA vez. */
      paymentKey: string;
      app: OidcAppView;
    }
  | { ok: false; error: string };

/** Registra una app: cliente OIDC + clave de email + clave de cobro, en una
 *  sola transacción. El owner registra una app y ya puede autenticar
 *  usuarios, enviar correo Y crear enlaces de pago en dólares. */
export async function registerApp(
  name: unknown,
  redirectUris: unknown,
  createdBy: string,
): Promise<RegisterResult> {
  const clean = typeof name === 'string' ? name.trim() : '';
  if (!NAME_RE.test(clean)) {
    return { ok: false, error: 'Nombre inválido: 2-64 caracteres (letras, números, espacio, punto, guion).' };
  }
  if (!Array.isArray(redirectUris) || redirectUris.length < 1 || redirectUris.length > MAX_URIS) {
    return { ok: false, error: `Indica de 1 a ${MAX_URIS} URLs de retorno, una por línea.` };
  }
  const uris: string[] = [];
  for (const raw of redirectUris) {
    const uri = typeof raw === 'string' ? raw.trim() : '';
    if (!uri || uri.length > MAX_URI_LENGTH) return { ok: false, error: 'URL de retorno inválida (máx. 300 caracteres).' };
    if (!isValidRedirectUri(uri)) {
      return { ok: false, error: `URL de retorno no válida: ${uri} — debe ser https (o http en localhost) y sin #.` };
    }
    if (!uris.includes(uri)) uris.push(uri);
  }
  if ((await db.oidcClient.count()) >= MAX_APPS) {
    return { ok: false, error: `Ya hay ${MAX_APPS} apps registradas: revoca alguna que no uses.` };
  }

  const clientId = CLIENT_ID_PREFIX + randomBytes(18).toString('base64url');
  const clientSecret = SECRET_PREFIX + randomBytes(32).toString('base64url');
  const emailKeyRaw = 'atma_' + randomBytes(32).toString('base64url');
  const paymentKeyRaw = 'atpa_' + randomBytes(32).toString('base64url');

  try {
    const created = await db.$transaction(async (tx) => {
      const client = await tx.oidcClient.create({
        data: {
          name: clean,
          clientId,
          clientSecretHash: sha256(clientSecret),
          redirectUris: JSON.stringify(uris),
          createdBy,
        },
      });
      await tx.emailAppKey.create({
        data: {
          name: clean,
          keyHash: sha256(emailKeyRaw),
          keyPrefix: emailKeyRaw.slice(0, 13),
          oidcClientId: clientId,
          createdBy,
        },
      });
      await tx.paymentAppKey.create({
        data: {
          name: clean,
          keyHash: sha256(paymentKeyRaw),
          keyPrefix: paymentKeyRaw.slice(0, 13),
          oidcClientId: clientId,
          createdBy,
        },
      });
      return client;
    });
    return {
      ok: true,
      clientSecret,
      emailKey: emailKeyRaw,
      paymentKey: paymentKeyRaw,
      app: (await listApps()).find((a) => a.id === created.id)!,
    };
  } catch (error) {
    const code = (error as { code?: string }).code;
    if (code === 'P2002') return { ok: false, error: 'Ya existe una app (o clave) con ese nombre.' };
    throw error;
  }
}

/** El cliente vivo que corresponde a un client_id. null = no existe/revocado. */
export async function activeClientByClientId(clientId: unknown) {
  if (typeof clientId !== 'string' || !clientId.startsWith(CLIENT_ID_PREFIX)) return null;
  if (clientId.length < 10 || clientId.length > 48) return null;
  const row = await db.oidcClient.findUnique({ where: { clientId } });
  if (!row || row.revokedAt) return null;
  return row;
}

/** ¿Es este el secreto del cliente? Comparación en tiempo constante. */
export function secretMatches(client: { clientSecretHash: string }, secret: unknown): boolean {
  if (typeof secret !== 'string' || !secret.startsWith(SECRET_PREFIX)) return false;
  const expected = Buffer.from(client.clientSecretHash, 'hex');
  const got = Buffer.from(sha256(secret), 'hex');
  return expected.length === got.length && timingSafeEqual(expected, got);
}

export async function touchClientAuth(clientRowId: string): Promise<void> {
  try {
    await db.oidcClient.update({ where: { id: clientRowId }, data: { lastAuthAt: new Date() } });
  } catch {
    // best-effort: el sello de uso nunca bloquea el flujo de login
  }
}

/** Nuevas URIs de retorno (PUT). */
export async function updateRedirectUris(
  id: unknown,
  redirectUris: unknown,
): Promise<{ ok: true; app: OidcAppView } | { ok: false; error: string }> {
  if (typeof id !== 'string' || id.length < 6 || id.length > 64) {
    return { ok: false, error: 'App desconocida.' };
  }
  if (!Array.isArray(redirectUris) || redirectUris.length < 1 || redirectUris.length > MAX_URIS) {
    return { ok: false, error: `Indica de 1 a ${MAX_URIS} URLs de retorno, una por línea.` };
  }
  const uris: string[] = [];
  for (const raw of redirectUris) {
    const uri = typeof raw === 'string' ? raw.trim() : '';
    if (!uri || uri.length > MAX_URI_LENGTH || !isValidRedirectUri(uri)) {
      return { ok: false, error: `URL de retorno no válida: ${uri}` };
    }
    if (!uris.includes(uri)) uris.push(uri);
  }
  const row = await db.oidcClient.findUnique({ where: { id } });
  if (!row) return { ok: false, error: 'App desconocida.' };
  await db.oidcClient.update({ where: { id }, data: { redirectUris: JSON.stringify(uris) } });
  return { ok: true, app: (await listApps()).find((a) => a.id === id)! };
}

/** Nuevo client_secret (la cruda vuelve UNA vez; la antigua deja de valer). */
export async function rotateSecret(
  id: unknown,
): Promise<{ ok: true; clientSecret: string } | { ok: false; error: string }> {
  if (typeof id !== 'string' || id.length < 6 || id.length > 64) {
    return { ok: false, error: 'App desconocida.' };
  }
  const row = await db.oidcClient.findUnique({ where: { id } });
  if (!row || row.revokedAt) return { ok: false, error: 'La app no existe o está revocada.' };
  const clientSecret = SECRET_PREFIX + randomBytes(32).toString('base64url');
  await db.oidcClient.update({
    where: { id },
    data: { clientSecretHash: sha256(clientSecret) },
  });
  return { ok: true, clientSecret };
}

/** Revoca la app: cliente, SUS claves (email y cobro) y sus tokens vivos,
 *  al instante. */
export async function revokeApp(
  id: unknown,
): Promise<{ ok: true; name: string } | { ok: false }> {
  if (typeof id !== 'string' || id.length < 6 || id.length > 64) return { ok: false };
  const row = await db.oidcClient.findUnique({ where: { id } });
  if (!row || row.revokedAt) return { ok: false };
  await db.$transaction([
    db.oidcClient.update({ where: { id }, data: { revokedAt: new Date() } }),
    db.emailAppKey.updateMany({
      where: { oidcClientId: row.clientId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    db.paymentAppKey.updateMany({
      where: { oidcClientId: row.clientId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    db.oidcToken.updateMany({
      where: { clientId: row.clientId, revokedAt: null },
      data: { revokedAt: new Date() },
    }),
    // «Aplicaciones conectadas»: nadie conservará una app que ya no existe.
    db.oidcAuthorization.deleteMany({ where: { clientId: row.clientId } }),
  ]);
  return { ok: true, name: row.name };
}
