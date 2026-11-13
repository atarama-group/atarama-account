// Atarama Account — guard de rutas + Content-Security-Policy con nonce
// (proxy de Next 16: SIEMPRE runtime Node.js).
//
// Reglas de sesión:
//   1. Usuario con sesión válida en "/"        → redirige a /panel
//   2. Usuario sin sesión en "/panel"          → redirige a /
//
// "Válida" significa dos cosas:
//   a) JWT firmado y sin expirar (verificación barata, sin red);
//   b) la fila Session correspondiente existe, está viva y pertenece al dueño
//      del token. Una sesión REVOCADA deja de ver incluso la carcasa del panel.
//
// CSP: cada petición de página genera un nonce; Next lo aplica
// automáticamente a SUS scripts (incluidos los de datos de vuelo) cuando ve la
// cabecera CSP en la petición entrante. Con 'strict-dynamic', un script
// legítimo puede cargar los chunks, pero un <script> inyectado por un XSS
// (sin nonce) no ejecuta. object-src 'none' y base-uri 'self' cierran el resto.
// El secreto se obtiene con requireEnv(): si falta la configuración o la BD no
// responde, falla RUIDOSO (500) en vez de dejar pasar a nadie.
import { NextRequest, NextResponse } from 'next/server';
import { jwtVerify } from 'jose';
import { randomBytes } from 'crypto';
import { requireEnv } from '@/lib/env';
import { db } from '@/lib/db';
import { SESSION_COOKIE } from '@/lib/auth/session-cookie';

/** Política CSP para páginas: scripts solo con nonce generado AHORA. */
function contentSecurityPolicy(nonce: string): string {
  const dev = process.env.NODE_ENV !== 'production';
  return [
    `default-src 'self'`,
    `script-src 'self' 'nonce-${nonce}' 'strict-dynamic'${dev ? " 'unsafe-eval'" : ''}`,
    `style-src 'self' 'unsafe-inline'`, // estilos inline de React/Radix y CSS de dev
    `img-src 'self' data: blob:`,
    `font-src 'self' data:`,
    `connect-src 'self'`,
    `object-src 'none'`,
    `base-uri 'self'`,
    `frame-ancestors 'none'`, // doble candado junto a X-Frame-Options: DENY
    `form-action 'self'`,
  ].join('; ');
}

async function hasValidSession(request: NextRequest): Promise<boolean> {
  const token = request.cookies.get(SESSION_COOKIE)?.value;
  if (!token) return false;

  let sub: string | undefined;
  let jti: string | undefined;
  try {
    // Algoritmo CLAVADO (HS256): mismo criterio que session.ts.
    const { payload } = await jwtVerify(token, new TextEncoder().encode(requireEnv('AUTH_SECRET')), {
      algorithms: ['HS256'],
    });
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
  const { pathname } = request.nextUrl;

  // Solo / y /panel deciden redirección por sesión — y solo ahí toca la
  // BD. Para el resto de páginas (404 incluido) el proxy solo estampa la CSP:
  // así el matcher catch-all no convierte cada asset en una consulta.
  const needsAuth = pathname === '/' || pathname === '/panel' || pathname.startsWith('/panel/');
  const logged = needsAuth ? await hasValidSession(request) : false;

  if (pathname === '/' && logged) {
    return NextResponse.redirect(new URL('/panel', request.url));
  }
  if ((pathname === '/panel' || pathname.startsWith('/panel/')) && !logged) {
    return NextResponse.redirect(new URL('/', request.url));
  }

  // Página que SÍ se renderiza: CSP con nonce fresco para esta petición.
  const nonce = randomBytes(16).toString('base64');
  const policy = contentSecurityPolicy(nonce);
  const requestHeaders = new Headers(request.headers);
  requestHeaders.set('Content-Security-Policy', policy); // Next extrae el nonce de aquí
  const response = NextResponse.next({ request: { headers: requestHeaders } });
  response.headers.set('Content-Security-Policy', policy); // y el navegador de aquí
  return response;
}

export const config = {
  // Catch-all de PÁGINAS: todo lleva CSP con nonce (el 404 incluido — una
  // página nueva no se le olvidará la política). Quedan fuera: /api (JSON,
  // sin HTML que inyectar), chunks y assets de _next, y cualquier ruta con
  // punto (imágenes, robots.txt, favicon).
  matcher: ['/((?!api|_next/static|_next/image|.*\\.).*)'],
};
