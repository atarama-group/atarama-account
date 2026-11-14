// Atarama Account — guard de rutas en el edge (se ejecuta ANTES de renderizar).
// Reglas:
//   1. Usuario con sesión válida en "/"        → redirige a /my-account
//   2. Usuario sin sesión en "/my-account"     → redirige a /
// Verifica la FIRMA del JWT (no toca la base de datos: es compatible con edge).
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';

const SESSION_COOKIE = 'atarama_session';

async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;
  try {
    await jwtVerify(token, new TextEncoder().encode(process.env.AUTH_SECRET ?? ''));
    return true;
  } catch {
    return false; // cookie ausente, manipulada o expirada
  }
}

export async function middleware(request: NextRequest) {
  const logged = await hasValidSession(request);
  const { pathname } = request.nextUrl;

  if (pathname === '/' && logged) {
    return NextResponse.redirect(new URL('/my-account', request.url));
  }
  if (pathname === '/my-account' && !logged) {
    return NextResponse.redirect(new URL('/', request.url));
  }
  return NextResponse.next();
}

export const config = {
  matcher: ['/', '/my-account'], // sin api, _next ni estáticos
};
