// /.well-known/openid-configuration — documento de DESCOBERTA OIDC.
// Una app hermana configura su librería OIDC con ESTA única URL:
//   issuer, authorization_endpoint, token_endpoint, userinfo_endpoint,
//   jwks_uri y lo que soportamos. El issuer se deriva de la cabecera Host
//   (tras Caddy/Vercel, x-forwarded-host): sin configuración y correcto
//   aunque el servidor enlace a 0.0.0.0.
import { NextResponse } from 'next/server';
import { baseUrlOf } from '@/lib/oidc/flow';

export async function GET(request: Request) {
  const base = baseUrlOf(request);
  return NextResponse.json(
    {
      issuer: base,
      authorization_endpoint: `${base}/api/oidc/authorize`,
      token_endpoint: `${base}/api/oidc/token`,
      userinfo_endpoint: `${base}/api/oidc/userinfo`,
      jwks_uri: `${base}/api/oidc/jwks`,
      response_types_supported: ['code'],
      grant_types_supported: ['authorization_code'],
      subject_type_supported: ['public'],
      id_token_signing_alg_values_supported: ['RS256'],
      scopes_supported: ['openid', 'profile'],
      token_endpoint_auth_methods_supported: ['client_secret_post', 'client_secret_basic'],
      code_challenge_methods_supported: ['S256'],
      claims_supported: ['sub', 'name', 'picture', 'role', 'updated_at'],
    },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  );
}
