// Atarama Account — flujo OIDC: códigos de autorización, tokens e id_token.
//
//   authorize → código de 5 MINUTOS, UN solo uso (hash en OidcCode)
//   token     → access_token de 1 hora (hash en OidcToken, revocable) +
//               id_token JWT RS256 con lo que la app necesita del usuario:
//               sub (id), name, picture (URL firmada) y role.
//   userinfo  → el access_token devuelve lo mismo que el id_token.
//
// La imagen de perfil NO es pública: picture lleva un HMAC expirable (10 min)
// calculado con AUTH_SECRET, así la app puede mostrar la foto sin sesión en
// Atarama Account pero el enlace muere solo y nadie puede fabricarlo.
import { createHash, createHmac, randomBytes, timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { requireEnv } from '@/lib/env';
import { creditClaims, getBalanceCents } from '@/lib/credits';
import { signIdToken } from './keys';

const CODE_TTL_MS = 5 * 60 * 1000;
const ACCESS_TTL_MS = 60 * 60 * 1000;
const ID_TOKEN_TTL_S = 600; // 10 minutos: sobra para validar la sesión
const PHOTO_SIG_TTL_S = 600;

const sha256 = (raw: string): string =>
  createHash('sha256').update(raw, 'utf8').digest('hex');

const rawToken = (): string => randomBytes(32).toString('base64url');

/** URL base del servicio (issuer, picture): si APP_URL está configurada, MANDA
 *  — el issuer del id_token, el jwks_uri del discovery y el claim picture no
 *  dependen de cabeceras controlables (v6.8: sin APP_URL, un atacante que
 *  alcanzara el origen directo con Host propio firmaría iss a su dominio).
 *  Sin APP_URL se usa la cabecera Host, no request.url — el standalone enlaza
 *  a 0.0.0.0 y el origin saldría «http://0.0.0.0:3000». Tras Caddy/Vercel,
 *  x-forwarded-host/proto manda. Mismo criterio que email/origin.ts. */
export function baseUrlOf(request: Request): string {
  const configured = process.env.APP_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host') ?? 'localhost:3000';
  const proto = request.headers.get('x-forwarded-proto') ?? (host.startsWith('localhost') || host.startsWith('127.') ? 'http' : 'https');
  return `${proto}://${host}`;
}

// ── URL firmada de la foto de perfil ────────────────────────────────────────

function photoSignature(userId: string, exp: number): string {
  return createHmac('sha256', requireEnv('AUTH_SECRET'))
    .update(`${userId}.${exp}`)
    .digest('base64url');
}

/** URL absoluta de la foto, válida 10 minutos (para el claim picture). */
export function pictureUrl(baseUrl: string, user: { id: string; photoUpdatedAt: Date | null }): string {
  if (!user.photoUpdatedAt) return ''; // sin foto: la app usa su fallback
  const exp = Math.floor(Date.now() / 1000) + PHOTO_SIG_TTL_S;
  const sig = photoSignature(user.id, exp);
  const version = user.photoUpdatedAt.getTime();
  return `${baseUrl}/api/oidc/photo/${user.id}?exp=${exp}&sig=${sig}&v=${version}`;
}

/** ¿Firma y caducidad válidas para servir esta foto? */
export function validPhotoSignature(userId: string, exp: string | null, sig: string | null): boolean {
  if (!exp || !sig) return false;
  const expNum = Number(exp);
  if (!Number.isInteger(expNum) || expNum * 1000 < Date.now()) return false;
  const expected = Buffer.from(photoSignature(userId, expNum));
  const got = Buffer.from(sig);
  return expected.length === got.length && timingSafeEqual(expected, got);
}

// ── Código de autorización ──────────────────────────────────────────────────

export interface IssuedCode {
  code: string;
}

/** Crea el código de autorización (la cruda solo viaja en la URL de retorno). */
export async function issueCode(input: {
  clientId: string;
  userId: string;
  redirectUri: string;
  scope: string;
  nonce: string;
  codeChallenge: string;
}): Promise<IssuedCode> {
  const code = rawToken();
  await db.oidcCode.create({
    data: {
      codeHash: sha256(code),
      clientId: input.clientId,
      userId: input.userId,
      redirectUri: input.redirectUri,
      scope: input.scope,
      nonce: input.nonce.slice(0, 128),
      codeChallenge: input.codeChallenge.slice(0, 64),
      expiresAt: new Date(Date.now() + CODE_TTL_MS),
    },
  });
  return { code };
}

export type ConsumeResult =
  | { ok: true; userId: string; scope: string; nonce: string }
  | { ok: false; reason: 'invalid' | 'expired' | 'client' | 'redirect' | 'pkce' };

/** Consume el código UNA vez, verificando cliente, redirect_uri y PKCE.
 *  Primero se VALIDA (findUnique) y solo si todo cuadra se GASTA de forma
 *  atómica (updateMany sobre usedAt: null): un intento con redirect_uri
 *  equivocado NO quema el código del usuario, y dos usos simultáneos del
 *  código correcto siguen siendo imposibles — uno solo gana el gasto. */
export async function consumeCode(
  code: unknown,
  clientId: string,
  redirectUri: string,
  codeVerifier: unknown,
): Promise<ConsumeResult> {
  if (typeof code !== 'string' || code.length < 20 || code.length > 128) {
    return { ok: false, reason: 'invalid' };
  }
  const row = await db.oidcCode.findUnique({ where: { codeHash: sha256(code) } });
  if (!row || row.usedAt) return { ok: false, reason: 'invalid' };
  if (row.clientId !== clientId) return { ok: false, reason: 'client' };
  if (row.redirectUri !== redirectUri) return { ok: false, reason: 'redirect' };
  if (row.expiresAt.getTime() < Date.now()) return { ok: false, reason: 'expired' };

  if (row.codeChallenge) {
    const verifier = typeof codeVerifier === 'string' ? codeVerifier : '';
    if (verifier.length < 43 || verifier.length > 128) return { ok: false, reason: 'pkce' };
    // PKCE S256: BASE64URL(SHA256(verifier)) debe ser EXACTAMENTE el challenge.
    const derived = createHash('sha256').update(verifier).digest('base64url');
    const a = Buffer.from(derived);
    const b = Buffer.from(row.codeChallenge);
    if (a.length !== b.length || !timingSafeEqual(a, b)) return { ok: false, reason: 'pkce' };
  }

  const spent = await db.oidcCode.updateMany({
    where: { codeHash: sha256(code), usedAt: null },
    data: { usedAt: new Date() },
  });
  if (spent.count === 0) return { ok: false, reason: 'invalid' }; // carreras

  return { ok: true, userId: row.userId, scope: row.scope, nonce: row.nonce };
}

// ── Retención: códigos y tokens vencidos no viven para siempre ─────────────
// Cada autorización deja una fila; sin purga, la tabla crecería sin control.
// Los índices por expiresAt (DDL) hacen la purga barata; se llama best-effort
// en cada authorize, igual que purgeOldActivity se llama en cada login.
const CODE_RETAIN_MS = 24 * 60 * 60 * 1000; // caducó hace más de 1 día
const TOKEN_RETAIN_MS = 7 * 24 * 60 * 60 * 1000; // caducó hace más de 7 días

export async function purgeExpiredOidc(): Promise<{ codes: number; tokens: number }> {
  const now = Date.now();
  const [codes, tokens] = await Promise.all([
    db.oidcCode.deleteMany({ where: { expiresAt: { lt: new Date(now - CODE_RETAIN_MS) } } }),
    db.oidcToken.deleteMany({ where: { expiresAt: { lt: new Date(now - TOKEN_RETAIN_MS) } } }),
  ]);
  return { codes: codes.count, tokens: tokens.count };
}

// ── Access token ────────────────────────────────────────────────────────────

export async function issueAccessToken(clientId: string, userId: string): Promise<{ token: string; expiresIn: number }> {
  const token = rawToken();
  await db.oidcToken.create({
    data: {
      tokenHash: sha256(token),
      clientId,
      userId,
      expiresAt: new Date(Date.now() + ACCESS_TTL_MS),
    },
  });
  return { token, expiresIn: Math.floor(ACCESS_TTL_MS / 1000) };
}

/** El usuario y cliente detrás de un access_token Bearer. null = inválido. */
export async function consumeAccessToken(raw: unknown): Promise<{ clientId: string; userId: string } | null> {
  if (typeof raw !== 'string' || raw.length < 20 || raw.length > 128) return null;
  const row = await db.oidcToken.findUnique({ where: { tokenHash: sha256(raw) } });
  if (!row || row.revokedAt || row.expiresAt.getTime() < Date.now()) return null;
  return { clientId: row.clientId, userId: row.userId };
}

// ── Aplicaciones conectadas ─────────────────────────────────────────────────
// Qué cuenta autorizó a qué app (tabla OidcAuthorization). La primera vez el
// consentimiento explícito crea la fila; después el authorize de una sesión
// viva entrega código directamente (SSO silencioso). «Desconectar» borra la
// fila y mata los access tokens vivos de esa app para ese usuario.

/** Registra (o renueva) que este usuario autorizó a esta app. */
export async function recordAuthorization(clientId: string, userId: string): Promise<void> {
  await db.oidcAuthorization.upsert({
    where: { userId_clientId: { userId, clientId } },
    create: { clientId, userId },
    update: { lastAuthorizedAt: new Date() },
  });
}

/** ¿Autorizó ya este usuario a esta app? (SSO silencioso mientras exista) */
export async function hasAuthorization(clientId: string, userId: string): Promise<boolean> {
  const row = await db.oidcAuthorization.findUnique({
    where: { userId_clientId: { userId, clientId } },
    select: { id: true },
  });
  return Boolean(row);
}

/** Autorizaciones del usuario, la más reciente primero. El nombre de la app
 *  lo resuelve quien lista (puede que el cliente ya no exista: fila huérfana). */
export async function listAuthorizations(userId: string) {
  return db.oidcAuthorization.findMany({
    where: { userId },
    orderBy: { lastAuthorizedAt: 'desc' },
    select: { clientId: true, firstAuthorizedAt: true, lastAuthorizedAt: true },
  });
}

/** «Desconectar»: borra la autorización y revoca los access tokens vivos de
 *  esa app para ese usuario. true si había algo que desconectar. */
export async function revokeAuthorization(clientId: string, userId: string): Promise<boolean> {
  const deleted = await db.oidcAuthorization.deleteMany({ where: { clientId, userId } });
  await db.oidcToken.updateMany({
    where: { clientId, userId, revokedAt: null },
    data: { revokedAt: new Date() },
  });
  return deleted.count > 0;
}

// ── id_token y userinfo ─────────────────────────────────────────────────────

export interface OidcUser {
  id: string;
  username: string;
  role: string;
  photoUpdatedAt: Date | null;
  createdAt: Date;
  /** v6.5 — el CORREO VERIFICADO de la cuenta, si la tiene. Solo con
   *  emailVerifiedAt se emiten los claims email/email_verified: un correo sin
   *  confirmar no es identidad. La app hermana lo usa para pre-llenar su
   *  perfil o para sus propias notificaciones; nunca para el cobro (eso va
   *  por su clave de cobro). */
  email?: string | null;
  emailVerifiedAt?: Date | null;
}

/** El usuario que la app recibe: id, nombre, imagen, rol y CRÉDITOS (saldo
 *  vivo en soles + céntimos para aritmética exacta). Los créditos viajan en
 *  el id_token y en el userinfo: cualquier app del grupo puede mostrarlos;
 *  para el saldo al segundo, GET /api/credits/balance con la clave de cobro.
 *  Es async porque lee el saldo de la base de datos. */
export async function userClaims(baseUrl: string, user: OidcUser): Promise<Record<string, unknown>> {
  return {
    sub: user.id,
    name: user.username,
    picture: pictureUrl(baseUrl, user),
    role: user.role,
    ...creditClaims(await getBalanceCents(user.id)),
    // v6.5 — email + email_verified SOLO si la cuenta tiene correo VERIFICADO:
    // sin verificación no hay claim (un correo sin confirmar no es identidad).
    ...(user.email && user.emailVerifiedAt
      ? { email: user.email, email_verified: true }
      : {}),
    updated_at: Math.floor((user.photoUpdatedAt ?? user.createdAt).getTime() / 1000),
  };
}

/** Construye y firma el id_token (RS256). */
export async function buildIdToken(input: {
  baseUrl: string;
  clientId: string;
  user: OidcUser;
  nonce: string;
}): Promise<string> {
  const now = Math.floor(Date.now() / 1000);
  return signIdToken({
    iss: input.baseUrl,
    aud: input.clientId,
    iat: now,
    exp: now + ID_TOKEN_TTL_S,
    ...(input.nonce ? { nonce: input.nonce } : {}),
    ...(await userClaims(input.baseUrl, input.user)),
  });
}
