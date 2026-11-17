// /api/admin/email — configuración del servicio de envío de correos (Admin · Email).
//   GET    → estado de los 3 proveedores (resend, brevo, smtp): configurado,
//            activo, resumen enmascarado y valores NO secretos.
//   PUT    { provider, values } → guarda/fusiona (secreto vacío = sin cambios).
//   POST   { provider }         → activa ese proveedor (exclusivo: apaga los demás).
//   DELETE { provider }         → borra la configuración de ese proveedor.
//
// VER (GET) es de owner/admin: el soporte no llega a esta sección y la API le
// devuelve 403. ESCRIBIR (PUT/POST/DELETE — las credenciales del correo de
// todo el grupo) es SOLO DEL OWNER desde que existe Admin · Aplicaciones.
// El rol se comprueba en BD con el userId de la cookie, nunca con datos del
// cliente. Los secretos se cifran con secret-box y JAMÁS salen del servidor:
// el GET los muestra enmascarados y el PUT entiende el campo vacío como
// "conservar el guardado". Cada cambio queda en el historial (email_config).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageConfig, canManageApps } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { isEmailProviderId, providerSpec } from '@/lib/email/providers';
import {
  getEmailStatus,
  saveEmailConfig,
  activateEmailProvider,
  deleteEmailConfig,
} from '@/lib/email/config';

const LIMIT_READ = 30;
const LIMIT_WRITE = 10; // guardar/activar/borrar: pocas veces por minuto basta
const WINDOW_MS = 60 * 1000;

const bodySchema = z.object({
  provider: z.string().max(16),
  values: z
    .record(
      z.string().max(64),
      z.union([z.string().max(1000), z.number(), z.boolean()]),
    )
    .optional(),
});

type Staff = { username: string; userId: string };

/** Sesión válida + owner/admin fresco desde la BD: VER la configuración. */
async function requireConfigStaff(): Promise<Staff | NextResponse> {
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true, role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageConfig(me.role)) {
    return jsonError(403, 'Solo el owner y los admins configuran el envío de email.');
  }
  return { username: me.username, userId: session.userId };
}

/** Sesión válida + SOLO owner, fresco desde la BD: ESCRIBIR credenciales. */
async function requireOwner(): Promise<Staff | NextResponse> {
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true, role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageApps(me.role)) {
    return jsonError(403, 'Solo el owner modifica las credenciales del envío de email.');
  }
  return { username: me.username, userId: session.userId };
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireConfigStaff();
  if (staff instanceof NextResponse) return staff;

  return NextResponse.json({ providers: await getEmailStatus() });
}

export async function PUT(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireOwner();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;
  if (!isEmailProviderId(body.provider)) return jsonError(400, 'Proveedor desconocido.');

  const result = await saveEmailConfig(body.provider, body.values ?? {}, staff.username);
  if (!result.ok) return jsonError(400, result.error);

  const name = providerSpec(body.provider)?.name ?? body.provider;
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: staff.userId,
    type: 'email_config',
    detail: `${name}: configuración guardada · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ providers: await getEmailStatus() });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireOwner();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;
  if (!isEmailProviderId(body.provider)) return jsonError(400, 'Proveedor desconocido.');

  const ok = await activateEmailProvider(body.provider);
  if (!ok) return jsonError(400, 'Ese proveedor no tiene configuración todavía.');

  const name = providerSpec(body.provider)?.name ?? body.provider;
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: staff.userId,
    type: 'email_config',
    detail: `${name}: activado como servicio de envío · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ providers: await getEmailStatus() });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireOwner();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;
  if (!isEmailProviderId(body.provider)) return jsonError(400, 'Proveedor desconocido.');

  const ok = await deleteEmailConfig(body.provider);
  if (!ok) return jsonError(404, 'No hay configuración que borrar.');

  const name = providerSpec(body.provider)?.name ?? body.provider;
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: staff.userId,
    type: 'email_config',
    detail: `${name}: configuración eliminada · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ providers: await getEmailStatus() });
}
