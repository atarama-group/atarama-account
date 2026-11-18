// POST /api/reclamaciones — Libro de Reclamaciones VIRTUAL, formulario PÚBLICO
// (sin sesión: la ley protege a todo consumidor, registrado o no). Valida los
// campos del art. 5 del Reglamento (D.S. 011-2011-PCM) y guarda una hoja
// correlativa; el id devuelto es el CÓDIGO DE CONSTANCIA que el consumidor
// debe recibir. Rate-limitado por IP: un libro público es imán de spam.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { logActivity } from '@/lib/auth/activity';
import { db } from '@/lib/db';

const LIMIT = 3; // por IP por hora: nadie legítimo abre tres reclamaciones seguidas
const WINDOW_MS = 60 * 60 * 1000;

const reclamacionSchema = z.object({
  nombres: z.string().trim().min(5, 'Escribe tus nombres y apellidos.').max(120),
  documento: z
    .string()
    .trim()
    .regex(/^[A-Za-z0-9]{8,20}$/, 'Documento inválido: DNI (8 dígitos), carnet de extranjería o RUC.'),
  domicilio: z.string().trim().min(5, 'El domicilio es obligatorio para las notificaciones.').max(200),
  telefono: z
    .string()
    .trim()
    .regex(/^[\d\s()+-]{6,20}$/, 'Teléfono inválido.')
    .optional()
    .or(z.literal('')),
  correo: z.string().trim().email('Correo inválido: ahí llegará la respuesta.').max(254),
  servicio: z.string().trim().min(5, 'Describe el producto o servicio contratado.').max(200),
  pedidoFecha: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/, 'Fecha del pedido inválida.')
    .optional()
    .or(z.literal('')),
  monto: z
    .string()
    .trim()
    .regex(/^\d+(\.\d{1,2})?$/, 'Monto inválido (usa soles, p. ej. 50.00).')
    .optional()
    .or(z.literal('')),
  descripcion: z.string().trim().min(20, 'Describe el hecho con al menos 20 caracteres.').max(4000),
  tipo: z.enum(['reclamo', 'queja']),
});

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'reclamaciones', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, reclamacionSchema);
  if (body instanceof NextResponse) return body;

  const montoCents = body.monto ? Math.round(Number(body.monto) * 100) : null;
  const pedidoFecha = body.pedidoFecha ? new Date(`${body.pedidoFecha}T12:00:00Z`) : null;

  const hoja = await db.reclamacion.create({
    data: {
      nombres: body.nombres,
      documento: body.documento,
      domicilio: body.domicilio,
      telefono: body.telefono || null,
      correo: body.correo.toLowerCase(),
      servicio: body.servicio,
      pedidoFecha,
      montoCents,
      descripcion: body.descripcion,
      tipo: body.tipo,
      ip: clientIp(request),
    },
  });

  // v6.6 — cobertura de auditoría: si el consumidor tiene SESIÓN, su historial
  // registra la hoja presentada (igual que un ticket de soporte). El anónimo no
  // deja evento: no hay userId al que colgarlo y la HOJA misma es su constancia
  // (el historial filtra por userId — un evento sin dueño no lo vería nadie).
  const session = await getSession();
  if (session) {
    await logActivity({
      userId: session.userId,
      type: 'reclamacion_created',
      detail: `Presentaste una ${body.tipo === 'queja' ? 'queja' : 'reclamación'} (hoja ${hoja.id}): el plazo de respuesta es ${body.tipo === 'queja' ? '15' : '30'} días calendario`,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent') ?? '',
    });
  }

  // Constancia de presentación: código correlativo + plazo legal de respuesta
  // (art. 25 del Código: 30 días calendario el reclamo; 15 la queja).
  return NextResponse.json(
    {
      codigo: hoja.id,
      fecha: hoja.createdAt,
      tipo: hoja.tipo,
      plazoDias: hoja.tipo === 'reclamo' ? 30 : 15,
    },
    { status: 201 },
  );
}
