// /api/oidc/userinfo — el TERCER paso (opcional) del inicio federado OIDC.
// La app hermana presenta el access_token y recibe la identidad del usuario:
//   GET o POST /api/oidc/userinfo
//   Authorization: Bearer <access_token>
//   → { sub (id), name, picture (URL firmada, 10 min), role, updated_at }
// Es EXACTAMENTE lo que la app necesita: id, imagen y rol — nada más.
// 401 con WWW-Authenticate: Bearer error="invalid_token" si el token no vale.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { guardApi } from '@/lib/auth/guard';
import { consumeAccessToken, userClaims, baseUrlOf } from '@/lib/oidc/flow';

const LIMIT_READ = 120;
const WINDOW_MS = 60 * 1000;

const invalidToken = () =>
  NextResponse.json(
    { error: 'invalid_token', error_description: 'Access token inválido o expirado.' },
    { status: 401, headers: { 'WWW-Authenticate': 'Bearer error="invalid_token"' } },
  );

async function handle(request: NextRequest) {
  const blocked = await guardApi(request, 'oidc-userinfo', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const auth = request.headers.get('authorization') ?? '';
  const token = auth.match(/^bearer\s+(\S+)$/i)?.[1] ?? '';
  const session = await consumeAccessToken(token);
  if (!session) return invalidToken();

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: {
      id: true,
      username: true,
      role: true,
      photoUpdatedAt: true,
      createdAt: true,
      suspendedAt: true, // suspensión fresca: el token (1 h) NO la sobrevive
      email: true, // v6.5: claims email/email_verified si está verificado
      emailVerifiedAt: true,
    },
  });
  // Cuenta suspendida o borrada → invalid_token: una suspensión corta también
  // la identidad que las apps hermanas ven, al instante y sin esperar la hora
  // de vida del access_token (mismo criterio que la sesión del panel).
  if (!user || user.suspendedAt) return invalidToken();

  return NextResponse.json(
    await userClaims(baseUrlOf(request), user),
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

export async function GET(request: NextRequest) {
  return handle(request);
}

export async function POST(request: NextRequest) {
  return handle(request);
}
