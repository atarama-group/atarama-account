// Atarama Account — validación de la PETICIÓN DE AUTORIZACIÓN OIDC.
// Compartida por la API (/api/oidc/authorize) y la pantalla de consentimiento
// (/autorizar): los mismos parámetros, las mismas reglas en ambos sitios.

export interface AuthorizeRequest {
  clientId: string;
  redirectUri: string;
  scope: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}

const SCOPES = new Set(['openid', 'profile']);

/** Parámetros correctos o el error OIDC que la app debe recibir en SU redirect
 *  (error=…&state=…). Cliente/redirect inválidos NO se redirigen: error aquí. */
export function parseAuthorizeRequest(
  params: URLSearchParams,
  client: { redirectUris: string },
): { ok: true; req: AuthorizeRequest } | { ok: false; redirectTo?: string; htmlError: string } {
  const clientId = params.get('client_id') ?? '';
  const redirectUri = params.get('redirect_uri') ?? '';
  const registered: string[] = (() => {
    try {
      const parsed: unknown = JSON.parse(client.redirectUris);
      return Array.isArray(parsed) ? (parsed.filter((u) => typeof u === 'string') as string[]) : [];
    } catch {
      return [];
    }
  })();

  const invalidRedirect = (msg: string) => ({ ok: false as const, htmlError: msg });

  if (!clientId || !redirectUri) {
    return invalidRedirect('Faltan client_id o redirect_uri.');
  }
  if (!registered.includes(redirectUri)) {
    // No revelamos si el cliente existe: mismo mensaje en ambos casos.
    return invalidRedirect('El redirect_uri no está registrado para esta aplicación.');
  }

  const state = (params.get('state') ?? '').slice(0, 300);
  const nonce = (params.get('nonce') ?? '').slice(0, 128);
  const redirectTo = (error: string, description: string) => {
    const target = new URL(redirectUri);
    const sep = target.search ? '&' : '?';
    const extra = new URLSearchParams({ error, error_description: description });
    if (state) extra.set('state', state);
    return `${redirectUri}${sep}${extra.toString()}`;
  };

  const responseType = params.get('response_type') ?? '';
  if (responseType !== 'code') {
    return {
      ok: false,
      redirectTo: redirectTo('unsupported_response_type', 'Solo response_type=code.'),
      htmlError: 'response_type no soportado.',
    };
  }

  const requested = (params.get('scope') ?? 'openid profile').split(/\s+/).filter(Boolean);
  if (requested.some((s) => !SCOPES.has(s))) {
    return {
      ok: false,
      redirectTo: redirectTo('invalid_scope', 'Scopes permitidos: openid profile.'),
      htmlError: 'scope no soportado.',
    };
  }
  const scope = requested.join(' ');

  const challenge = params.get('code_challenge') ?? '';
  const method = params.get('code_challenge_method') ?? '';
  if (challenge && method !== 'S256') {
    return {
      ok: false,
      redirectTo: redirectTo('invalid_request', 'PKCE: solo code_challenge_method=S256.'),
      htmlError: 'PKCE inválido.',
    };
  }
  if (challenge && !/^[A-Za-z0-9_-]{43,128}$/.test(challenge)) {
    return {
      ok: false,
      redirectTo: redirectTo('invalid_request', 'code_challenge con formato S256 inválido.'),
      htmlError: 'PKCE inválido.',
    };
  }

  return { ok: true, req: { clientId, redirectUri, scope, state, nonce, codeChallenge: challenge } };
}
