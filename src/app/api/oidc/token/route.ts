// /api/oidc/token — el SEGUNDO paso del inicio de sesión federado (OIDC).
// La app hermana (SU backend, nunca el navegador) cambia el código por tokens:
//   POST /api/oidc/token
//   Content-Type: application/x-www-form-urlencoded   (o application/json)
//   grant_type=authorization_code&code=…&redirect_uri=…&client_id=…&client_secret=…
//   (autenticación también aceptada por cabecera Basic; PKCE con code_verifier)
// Respuesta (Cache-Control: no-store, como exige la spec):
//   { access_token, token_type: "Bearer", expires_in, id_token, scope }
// Errores RFC 6749: { error } — invalid_client (401), invalid_grant,
// unsupported_grant_type, invalid_request (400). Mensajes genéricos: un
// código gastado, expirado o inventado reciben la MISMA respuesta.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { guardApi, clientIp } from '@/lib/auth/guard';
import {
  consumeCode,
  issueAccessToken,
  buildIdToken,
  baseUrlOf,
  type OidcUser,
} from '@/lib/oidc/flow';
import { activeClientByClientId, secretMatches } from '@/lib/oidc/clients';

const LIMIT_TOKEN = 30; // el backend de la app reintenta poco; sobra
const WINDOW_MS = 60 * 1000;

/** grant_type / error con el vocabulario exacto de RFC 6749. */
const oauthError = (status: number, error: string, description: string) =>
  NextResponse.json({ error, error_description: description }, {
    status,
    headers: { 'Cache-Control': 'no-store', ...(status === 401 ? { 'WWW-Authenticate': 'Basic realm="atarama-account"' } : {}) },
  });

const MAX_TOKEN_BODY = 64 * 1024; // ningún canje real pasa de unos pocos KB

/** Lee el cuerpo en form-urlencoded (la spec) o JSON (comodidad), CON TOPE:
 *  se comprueba content-length ANTES de leer y se re-mide en bytes después —
 *  sin tope, un POST gigantesco reservaría memoria sin control (auto-DoS).
 *  multipart NO se acepta: RFC 6749 manda application/x-www-form-urlencoded. */
async function readParams(request: NextRequest): Promise<Map<string, string> | null> {
  const declared = Number(request.headers.get('content-length') ?? 0);
  if (declared > MAX_TOKEN_BODY) return null;
  const rawText = await request.text().catch(() => null);
  if (rawText === null || Buffer.byteLength(rawText) > MAX_TOKEN_BODY) return null;

  const params = new Map<string, string>();
  const contentType = request.headers.get('content-type') ?? '';
  if (contentType.includes('application/json')) {
    let json: unknown;
    try {
      json = JSON.parse(rawText);
    } catch {
      return params; // JSON inválido: los checks de abajo lo rechazan igual
    }
    if (json && typeof json === 'object' && !Array.isArray(json)) {
      for (const [k, v] of Object.entries(json as Record<string, unknown>)) {
        if (typeof v === 'string') params.set(k, v);
      }
    }
  } else {
    for (const [k, v] of new URLSearchParams(rawText)) {
      params.set(k, v);
    }
  }
  // La cabecera Basic manda sobre el body si llegan ambos.
  const basic = request.headers.get('authorization');
  if (basic?.startsWith('Basic ')) {
    try {
      const decoded = atob(basic.slice(6));
      const sep = decoded.indexOf(':');
      if (sep > 0) {
        params.set('client_id', decodeURIComponent(decoded.slice(0, sep)));
        params.set('client_secret', decodeURIComponent(decoded.slice(sep + 1)));
      }
    } catch {
      // Basic malformado: cae en invalid_client más abajo
    }
  }
  return params;
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'oidc-token', LIMIT_TOKEN, WINDOW_MS);
  if (blocked) return blocked;

  const params = await readParams(request);
  if (!params) return oauthError(400, 'invalid_request', 'Cuerpo demasiado grande o ilegible.');
  if (params.get('grant_type') !== 'authorization_code') {
    return oauthError(400, 'unsupported_grant_type', 'Solo grant_type=authorization_code.');
  }

  const clientId = params.get('client_id') ?? '';
  const client = await activeClientByClientId(clientId);
  if (!client || !secretMatches(client, params.get('client_secret'))) {
    return oauthError(401, 'invalid_client', 'client_id o client_secret inválidos.');
  }

  const redirectUri = params.get('redirect_uri') ?? '';
  const result = await consumeCode(params.get('code'), clientId, redirectUri, params.get('code_verifier'));
  if (!result.ok) {
    // invalid para todo: gastado, expirado, redirect distinto o PKCE que falla.
    return oauthError(400, 'invalid_grant', 'Código inválido, expirado o ya utilizado.');
  }

  const user = (await db.user.findUnique({
    where: { id: result.userId },
    select: {
      id: true,
      username: true,
      role: true,
      photoUpdatedAt: true,
      createdAt: true,
      suspendedAt: true,
      email: true, // v6.5: claims email/email_verified si está verificado
      emailVerifiedAt: true,
    },
  })) satisfies OidcUser | null;
  if (!user || user.suspendedAt) {
    return oauthError(400, 'invalid_grant', 'Código inválido, expirado o ya utilizado.');
  }

  const { token, expiresIn } = await issueAccessToken(clientId, user.id);
  const idToken = await buildIdToken({
    baseUrl: baseUrlOf(request),
    clientId,
    user,
    nonce: result.nonce,
  });

  return NextResponse.json(
    {
      access_token: token,
      token_type: 'Bearer',
      expires_in: expiresIn,
      id_token: idToken,
      scope: result.scope,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}
