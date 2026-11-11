// Atarama Account — guard de rutas (proxy de Next 16: SIEMPRE runtime Node.js).
// Reglas:
//   1. Usuario con sesión válida en "/"        → redirige a /my-account
//   2. Usuario sin sesión en "/my-account"     → redirige a /
// El secreto se obtiene con requireEnv(): lee .env si existe (VPS) y si no usa
// las variables del sistema (Vercel). Funciona igual en ambos entornos y, si
// falta la configuración, falla RUIDOSO (500) en vez de dejar pasar a nadie.
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { requireEnv } from '@/lib/env';

const SESSION_COOKIE = 'atarama_session';

async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;

  try {
    await jwtVerify(token, new TextEncoder().encode(requireEnv('AUTH_SECRET')));
    return true;
  } catch {
    return false; // cookie ausente, manipulada o expirada
  }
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
