// POST /api/auth/logout — cierra la sesión actual.
// Revoca su fila en la tabla Session (así el token deja de valer aunque se
// reenvíe) y deja constancia en el historial de actividad.
//
// SALIR DEBE SER RÁPIDO Y A PRUEBA DE TODO: la identidad (userId + jti) sale
// del JWT verificado por firma — cero consultas de lectura — y revocación y
// registro corren EN PARALELO. En producción con BD remota esto pasa de ~5
// idas secuenciales a una. Si la BD está caída, la cookie se limpia IGUAL:
// nadie debe quedar atascado dentro de su cuenta porque el servidor falle.
import { NextRequest, NextResponse } from 'next/server';
import { destroySession, readSessionClaims } from '@/lib/auth/session';
import { revokeDbSession } from '@/lib/auth/db-session';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { clientIp } from '@/lib/auth/guard';

export async function POST(request: NextRequest) {
  const claims = await readSessionClaims();
  if (claims) {
    const ip = clientIp(request);
    const userAgent = request.headers.get('user-agent') ?? '';
    await Promise.allSettled([
      revokeDbSession(claims.userId, claims.jti),
      logActivity({
        userId: claims.userId,
        type: 'logout',
        detail: activityDetail(describeUserAgent(userAgent), ip),
        ip,
        userAgent,
      }),
    ]);
  }
  await destroySession(); // SIEMPRE, incluso si todo lo anterior falló
  // El «Salir» SIN JavaScript (form nativo de la cabecera del panel) espera un
  // HTTP, no JSON: ese POST viaja como application/x-www-form-urlencoded y se
  // responde con 303 a "/" — el navegador navega y el proxy muestra la landing.
  // El fetch del cliente YA hidratado va sin ese content-type y recibe JSON.
  if (request.headers.get('content-type')?.includes('application/x-www-form-urlencoded')) {
    return NextResponse.redirect(new URL('/', request.url), 303);
  }
  return NextResponse.json({ ok: true });
}
