// Atarama Account — origen PÚBLICO para los enlaces de los correos del sistema.
//
// Los correos del sistema (enlace de recuperación, cancelación de verificación)
// necesitan una URL absoluta. Fuente única de verdad:
//   · APP_URL (lista blanca de env.ts) — fijada en producción: los enlaces usan
//     SIEMPRE el dominio propio, aunque la petición llegue con un Host
//     manipulado (phishing por cabecera).
//   · Si no hay APP_URL, el host con el que llegó la petición (Vercel/VPS sin
//     configuración), validado con regex estricta (sin esquema, credenciales ni
//     espacios: nada que permita engañar al href).
// Usan: forgot-password (enlace /recuperar) y profile email/cancel (enlace de
// cancelación). Un solo criterio, dos correos.
import type { NextRequest } from 'next/server';

export function publicOriginOf(request: NextRequest): string {
  const configured = process.env.APP_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return '';
  const proto = request.headers.get('x-forwarded-proto') ?? 'https';
  return `${proto}://${host}`;
}
