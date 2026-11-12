// /api/oidc/jwks — las claves PÚBLICAS de firma de id_tokens (RS256).
// Las apps hermanas verifican la firma del id_token contra este documento,
// sin secretos compartidos: solo la mitad pública (n, e) del JWK.
// Cacheable 5 min: kid identifica la clave si algún día rota.
import { NextResponse } from 'next/server';
import { activeSigningKey, publicJwkOf } from '@/lib/oidc/keys';

export async function GET() {
  const key = await activeSigningKey();
  return NextResponse.json(
    { keys: [publicJwkOf(key)] },
    { headers: { 'Cache-Control': 'public, max-age=300' } },
  );
}
