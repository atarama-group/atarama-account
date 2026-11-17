// GET /api/profile/email/cancel — el RECHAZO del correo de verificación (v6.5).
//
// El enlace que viaja en el propio correo de verificación. Para QUIÉN NO TIENE
// cuenta (o no reconoce la dirección): un click anula la verificación pendiente
// de esa dirección — sin login, sin código, sin panel. Escenario que resuelve:
// alguien escribió mal un correo y tocó el de otra persona, o lo puso de
// propósito: el verdadero dueño del buzón corta el intento al instante.
//
//   GET /api/profile/email/cancel?token=<secreto base64url>
//   → página HTML corporativa (sin scripts: CSP segura) confirmando la baja.
//
// Seguridad:
//   · El token es un secreto de 256 bits que SOLO viaja en el correo del
//     buzón (la única cosa que el dueño del buzón tiene y otros no).
//   · En la BD vive SOLO su hash (cancelHash) — un dump no entrega enlaces.
//   · Es de UN SOLO USO (usedAt) y con la misma vida que el código (10 min):
//     una verificación vencida no deja cola que cancelar.
//   · Rate limit por IP (10/10 min): el enlace es inofensivo, pero no es un
//     endpoint para martillear.
//   · La respuesta es NEUTRA siempre: no delata si el token existió, ya se
//     usó o expiró (una página de error distinta sería un oráculo).
//   · La cancelación NO borra el correo de la cuenta: solo ANULA la
//     verificación pendiente. El dueño de la cuenta puede reponerla cuando
//     quiera; el dueño del buzón no recibe más nada de esta.
import { NextRequest } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { db } from '@/lib/db';
import { guardApi } from '@/lib/auth/guard';
import { sha256 } from '@/lib/auth/recovery';
import { logActivity } from '@/lib/auth/activity';

const LIMIT = 10;
const WINDOW_MS = 10 * 60 * 1000;

const page = (title: string, body: string) => `<!DOCTYPE html>
<html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1">
<title>${title}</title></head>
<body style="margin:0;padding:0;background-color:#f4f4f5;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f4f4f5;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;max-width:100%;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e4e7;">
  <tr><td style="background-color:#18181b;padding:22px 40px;">
    <span style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:20px;font-weight:700;color:#ffffff;">Atarama</span>
    <span style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:20px;font-weight:400;color:#a1a1aa;"> Account</span>
  </td></tr>
  <tr><td style="padding:36px 40px 20px 40px;">
    <h1 style="margin:0 0 14px 0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:22px;font-weight:700;color:#18181b;">${title}</h1>
    <p style="margin:0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#3f3f46;">${body}</p>
  </td></tr>
  <tr><td style="padding:16px 40px;border-top:1px solid #e4e4e7;background-color:#fafafa;">
    <p style="margin:0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;color:#a1a1aa;">© ${new Date().getFullYear()} Atarama — mensaje automático; no respondas a este correo.</p>
  </td></tr>
</table>
</td></tr>
</table>
</body></html>`;

const headers = { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store' };

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'email-cancel', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const token = request.nextUrl.searchParams.get('token') ?? '';
  // Formato del secreto: 43 chars base64url (32 bytes). Lo que no lo cumple se
  // responde igual que un token válido-but-gastado: sin oráculo.
  const plausible = /^[A-Za-z0-9_-]{43}$/.test(token);

  let cancelled = false;
  if (plausible) {
    const row = await db.emailVerificationToken.findFirst({
      where: { cancelHash: sha256(token), usedAt: null, expiresAt: { gt: new Date() } },
      select: { id: true, userId: true, email: true },
    });
    if (row) {
      // updateMany con usedAt: null en el where: si DOS clicks llegan a la
      // vez, solo UNO gana (la fila ya marcada no vuelve a pasar por aquí).
      const won = await db.emailVerificationToken.updateMany({
        where: { id: row.id, usedAt: null },
        data: { usedAt: new Date() },
      });
      cancelled = won.count > 0;
      if (cancelled) {
        await logActivity({
          userId: row.userId,
          type: 'email_verify_cancelled',
          detail: `Se canceló la verificación pendiente de ${row.email} desde el enlace del correo`,
          ip: request.headers.get('x-forwarded-for')?.split(',')[0]?.trim() ?? '',
          userAgent: request.headers.get('user-agent') ?? '',
        });
      }
    }
  }
  // timingSafeEqual no aplica aquí (la búsqueda es por hash indexado en BD, no
  // una comparación byte a byte con el atacante en control del largo).

  if (cancelled) {
    return new Response(
      page(
        'Verificación cancelada',
        'El correo de verificación quedó <strong>anulado</strong>: ese código ya no sirve y esa dirección <strong>no</strong> se vinculará a ninguna cuenta. Si la dirección era tuya y querías usarla, puedes pedirla de nuevo desde la cuenta que la agregó.',
      ),
      { headers },
    );
  }
  // Token inválido, ya usado o vencido: MISMA página neutra (sin oráculo).
  return new Response(
    page(
      'Enlace ya gestionado',
      'Este enlace de cancelación <strong>ya no está activo</strong>: fue usado antes o venció. Si sigues recibiendo correos de verificación que no te corresponden, responde a ninguno: ya están anulados o caducarán solos en minutos.',
    ),
    { headers },
  );
}
