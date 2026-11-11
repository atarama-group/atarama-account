// Atarama Account — guard de rutas (proxy de Next 16: SIEMPRE runtime Node.js).
// Reglas:
//   1. Usuario con sesión válida en "/"        → redirige a /my-account
//   2. Usuario sin sesión en "/my-account"     → redirige a /
//
// "Válida" ahora significa dos cosas:
//   a) JWT firmado y sin expirar (verificación barata, sin red);
//   b) la fila Session correspondiente existe, está viva y pertenece al dueño
//      del token. Así una sesión REVOCADA ("cerrar los demás dispositivos",
//      cambio de contraseña, all:true) deja de ver incluso la carcasa del
//      panel: antes las APIs la rechazaban, pero la página se pintaba.
// El secreto se obtiene con requireEnv(): lee .env si existe (VPS) y si no usa
// las variables del sistema (Vercel). Si falta la configuración o la BD no
// responde, falla RUIDOSO (500) en vez de dejar pasar a nadie.
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { requireEnv } from '@/lib/env';
import { db } from '@/lib/db';

const SESSION_COOKIE = 'atarama_session';

async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;

  let sub: string | undefined;
  let jti: string | undefined;
  try {
    const { payload } = await jwtVerify(token, new TextEncoder().encode(requireEnv('AUTH_SECRET')));
    sub = typeof payload.sub === 'string' ? payload.sub : undefined;
    jti = typeof payload.jti === 'string' ? payload.jti : undefined;
  } catch {
    return false; // cookie ausente, manipulada o expirada
  }
  if (!sub || !jti) return false; // token antiguo anterior a las sesiones

  const row = await db.session.findUnique({
    where: { id: jti },
    select: { userId: true, revokedAt: true },
  });
  return Boolean(row && !row.revokedAt && row.userId === sub);
}

export default async function proxy(request: NextRequest) {
  const logged = await hasValidSession(request);
  const { pathname } = request.nextUrl;

  if (pathname === '/' && logged) {
    return NextResponse.redirect(new URL('/my-account', request.url));
  }
  if (pathname.startsWith('/my-account') && !logged) {
    return NextResponse.redirect(new URL('/', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/my-account', '/my-account/:path*'], // sin api, _next ni estáticos
};
