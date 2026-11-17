// POST /api/auth/forgot-password — «¿Olvidaste tu contraseña?»
//
// Recibe un identificador (username O correo) y, SOLO si la cuenta tiene un
// correo VERIFICADO, crea un token de un solo uso (30 min) y le envía el
// enlace /recuperar?token=… por correo. La respuesta es GENÉRICA siempre:
// ni delata si la cuenta existe, ni si tiene correo, ni si está verificada.
//
// Defensas:
//   · Rate limit por IP (5 / 15 min) y por CUENTA (3 / hora): el segundo
//     impide bombardear el buzón de alguien rotando IPs.
//   · El token se guarda SOLO como hash SHA-256 (recovery.ts): un dump de la
//     BD no entrega enlaces válidos.
//   · El envío no puede saltarse el filtro de opt-out… salvo por la bandera
//     `transactional` de send.ts: este correo lo pidió el propio usuario.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { forgotPasswordSchema } from '@/lib/auth/validation';
import { guardApi, guardAccount, parseBody } from '@/lib/auth/guard';
import { newResetToken, RESET_TTL_MS } from '@/lib/auth/recovery';
import { sendEmail } from '@/lib/email/send';
import { corporateEmail } from '@/lib/email/templates';
import { bumpAccountAttempts } from '@/lib/auth/rate-limit';

const LIMIT = 5;
const WINDOW_MS = 15 * 60 * 1000;
const PER_ACCOUNT_LIMIT = 3;
const PER_ACCOUNT_WINDOW_MS = 60 * 60 * 1000;

/** Origen público para el enlace: APP_URL si existe (lista blanca de env.ts),
 *  si no, el host con el que llegó la petición (Vercel o VPS, sin config). */
function publicOrigin(request: NextRequest): string {
  const configured = process.env.APP_URL;
  if (configured) return configured.replace(/\/+$/, '');
  const host = request.headers.get('x-forwarded-host') ?? request.headers.get('host');
  if (!host || !/^[a-z0-9.-]+(:\d+)?$/i.test(host)) return '';
  const proto = request.headers.get('x-forwarded-proto') ?? 'https';
  return `${proto}://${host}`;
}

/** Cuerpo del correo de recuperación con la plantilla corporativa del sistema. */
function resetEmail(link: string, minutes: number): { text: string; html: string } {
  return corporateEmail({
    title: 'Crea una contraseña nueva',
    intro:
      'Recibimos una solicitud para restablecer la contraseña de tu cuenta de Atarama Account. Para continuar, pulsa el botón de abajo:',
    cta: { label: 'Crear una contraseña nueva', href: link },
    note: `El enlace vence en ${minutes} minutos y funciona una sola vez.`,
    footer:
      'Si no fuiste tú, ignora este correo: tu contraseña sigue igual y sin el enlace nadie puede cambiarla. Al crear la contraseña nueva se cierran todas las sesiones abiertas de tu cuenta.',
  });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'forgot-password', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, forgotPasswordSchema);
  if (body instanceof NextResponse) return body;

  const id = body.identifier;
  const user = await db.user.findFirst({
    where: { OR: [{ username: id }, { username: id.toLowerCase() }, { email: id.toLowerCase() }] },
    select: { id: true, username: true, email: true, emailVerifiedAt: true },
  });

  // Solo una cuenta con correo VERIFICADO recibe el enlace: un correo mal
  // escrito no puede convertirse en puerta de entrada de otra persona.
  if (user && user.email && user.emailVerifiedAt) {
    const acctBlocked = await guardAccount(`forgot:${user.id}`, PER_ACCOUNT_LIMIT, PER_ACCOUNT_WINDOW_MS);
    if (!acctBlocked) {
      const origin = publicOrigin(request);
      if (origin) {
        // Un solo token vivo por cuenta: un enlace nuevo invalida el anterior.
        await db.passwordResetToken.deleteMany({ where: { userId: user.id } });
        const { raw, hash } = newResetToken();
        await db.passwordResetToken.create({
          data: { userId: user.id, tokenHash: hash, expiresAt: new Date(Date.now() + RESET_TTL_MS) },
        });
        // Techo por cuenta (3/hora) que cuenta CADA envío — hallazgo de la
        // auditoría v6.4: guardAccount solo COMPRUEBA el contador; sin este
        // bump explícito el límite no crecía y el buzón del destinatario era
        // bombardeable rotando IPs. La respuesta sigue siendo genérica.
        await bumpAccountAttempts(`forgot:${user.id}`);
        const link = `${origin}/recuperar?token=${raw}`;
        // El resultado del envío NO cambia la respuesta (genérica): si el
        // proveedor falla, el usuario puede pedir otro enlace.
        await sendEmail({
          to: [user.email],
          subject: 'Recupera tu contraseña de Atarama Account',
          ...resetEmail(link, Math.round(RESET_TTL_MS / 60000)),
          transactional: true,
        }).catch(() => undefined);
      }
    }
  }

  // Limpieza best-effort de tokens vencidos/gastados de más de 24 h.
  db.passwordResetToken
    .deleteMany({ where: { OR: [{ expiresAt: { lt: new Date() } }, { usedAt: { lt: new Date(Date.now() - 24 * 3600_000) } }] } })
    .catch(() => undefined);

  return NextResponse.json({
    ok: true,
    message:
      'Si tu cuenta tiene un correo verificado, te enviamos un enlace para crear una contraseña nueva. Revisa tu bandeja (y el spam): el enlace vence en 30 minutos y funciona una sola vez.',
  });
}
