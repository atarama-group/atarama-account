// GET /api/admin/reclamaciones — el Libro de Reclamaciones para el staff
// (owner/admin/support): hojas más recientes primero (tope 200) + opcional
// filtro por estado. El formulario es público, así que el guard de rol es
// doble: sesión viva + rol FRESCO de la BD.
// POST /api/admin/reclamaciones — registra la RESPUESTA del proveedor a una
// hoja ({ id, respuesta }): estado respondido + fecha + username del staff.
// La notificación al consumidor va por el correo que dejó en la hoja.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, jsonError, parseBody, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { isAdminRole } from '@/lib/auth/roles';
import { logActivity } from '@/lib/auth/activity';
import { corporateEmail } from '@/lib/email/templates';
import { sendEmail } from '@/lib/email/send';

async function requireStaff() {
  const session = await getSession();
  if (!session) return { error: jsonError(401, 'Sin sesión activa.') };
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, role: true, username: true },
  });
  if (!isAdminRole(me?.role)) return { error: jsonError(403, 'Solo el staff abre el Libro de Reclamaciones.') };
  return { me: me! };
}

export async function GET(request: NextRequest) {
  // v6.8: el libro completo (200 hojas con datos personales) sin límite hasta
  // ahora — una sesión de staff podía martillearlo sin llegar a 429.
  const blocked = await guardApi(request, 'admin-reclamaciones-list', 60, 60 * 1000);
  if (blocked) return blocked;
  const guard = await requireStaff();
  if (guard.error) return guard.error;

  const hojas = await db.reclamacion.findMany({
    orderBy: { createdAt: 'desc' },
    take: 200,
    select: {
      id: true,
      nombres: true,
      documento: true,
      domicilio: true,
      telefono: true,
      correo: true,
      servicio: true,
      pedidoFecha: true,
      montoCents: true,
      descripcion: true,
      tipo: true,
      estado: true,
      respuesta: true,
      respondedAt: true,
      respondedBy: true,
      createdAt: true,
    },
  });
  return NextResponse.json({ hojas });
}

const respuestaSchema = z.object({
  id: z.number().int().positive(),
  respuesta: z.string().trim().min(10, 'La respuesta formal es obligatoria.').max(4000),
});

export async function POST(request: NextRequest) {
  // v6.8: mutación de staff sin ningún límite hasta ahora (dispara correo al
  // consumidor, así que también corta re-respuestas en masa por error de UI).
  const blocked = await guardApi(request, 'admin-reclamaciones-respuesta', 30, 60 * 1000);
  if (blocked) return blocked;
  const guard = await requireStaff();
  if (guard.error) return guard.error;

  const body = await parseBody(request, respuestaSchema);
  if (body instanceof NextResponse) return body;

  const hoja = await db.reclamacion.findUnique({ where: { id: body.id } });
  if (!hoja) return jsonError(404, 'Esa hoja del libro no existe.');

  const updated = await db.reclamacion.update({
    where: { id: hoja.id },
    data: {
      estado: 'respondido',
      respuesta: body.respuesta,
      respondedAt: new Date(),
      respondedBy: guard.me.username,
    },
  });
  await logActivity({
    admin: true,
    userId: guard.me.id,
    type: 'reclamacion_respondida',
    detail: `Respondiste el Libro de Reclamaciones N.º ${updated.id} (${updated.tipo}) de ${updated.nombres}`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });

  // La respuesta formal llega al CORREO que el consumidor dejó en la hoja
  // (v6.9: hasta hoy solo quedaba en el panel — el Reglamento exige hacerla
  // llegar al reclamante). Va como transaccional: el consumidor dejó su correo
  // precisamente para recibir esta respuesta (D.S. 011-2011-PCM). El texto se
  // interpola vía corporateEmail, que escapa todo — sin HTML inyectable.
  void sendEmail({
    to: [updated.correo],
    subject: `Respuesta a tu ${updated.tipo === 'queja' ? 'queja' : 'reclamo'} N.º ${updated.id} — Atarama Group`,
    ...corporateEmail({
      title: `Respuesta a tu ${updated.tipo === 'queja' ? 'queja' : 'reclamo'} N.º ${updated.id}`,
      intro:
        `Estimado(a) ${updated.nombres}: su ${updated.tipo === 'queja' ? 'queja' : 'reclamo'} registrado el ` +
        `${updated.createdAt.toLocaleDateString('es-PE')} sobre «${updated.servicio}» fue respondido. ` +
        'Esta es la respuesta formal de Atarama Group:',
      note: updated.respuesta ?? '',
      footer:
        `Fecha de la respuesta: ${updated.respondedAt?.toLocaleDateString('es-PE') ?? ''}. ` +
        'Puede ver el estado de su hoja en el panel de Atarama Account o escribirnos por el formulario de soporte.',
    }),
    transactional: true,
  }).catch(() => undefined);

  return NextResponse.json({ ok: true, estado: updated.estado, respondedAt: updated.respondedAt });
}
