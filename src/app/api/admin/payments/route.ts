// /api/admin/payments — configuración del servicio de cobros (Admin · Pagos).
// Espejo exacto de /api/admin/email:
//   GET    → estado del proveedor (mercadopago): configurado, activo, resumen
//            enmascarado, token NO secreto si lo hubiera y DETECCIÓN del
//            entorno (envConfigured/envSummary: el .env funciona sin panel).
//   PUT    { provider, values } → guarda/fusiona (token vacío = sin cambios).
//   POST   { provider }         → activa ese proveedor.
//   DELETE { provider }         → borra la configuración guardada (el token
//            del entorno NO se borra: es del sistema operativo).
//
// VER (GET) es de owner/admin; ESCRIBIR (PUT/POST/DELETE — las credenciales de
// cobro de todo el grupo) es SOLO DEL OWNER, como las credenciales de email.
// El rol se comprueba en BD con el userId de la cookie. El token se cifra con
// secret-box y JAMÁS sale del servidor. Cada cambio queda en el historial
// (payment_config).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageConfig, canManageApps } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { isPaymentProviderId, paymentProviderSpec } from '@/lib/payments/providers';
import {
  getPaymentStatus,
  savePaymentConfig,
  activatePaymentProvider,
  deletePaymentConfig,
} from '@/lib/payments/config';

const LIMIT_READ = 30;
const LIMIT_WRITE = 10;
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
    return jsonError(403, 'Solo el owner y los admins configuran los cobros.');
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
    return jsonError(403, 'Solo el owner modifica las credenciales de cobro.');
  }
  return { username: me.username, userId: session.userId };
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-payments', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireConfigStaff();
  if (staff instanceof NextResponse) return staff;

  return NextResponse.json({ providers: await getPaymentStatus() });
}

export async function PUT(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-payments-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireOwner();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;
  if (!isPaymentProviderId(body.provider)) return jsonError(400, 'Proveedor desconocido.');

  const result = await savePaymentConfig(body.provider, body.values ?? {}, staff.username);
  if (!result.ok) return jsonError(400, result.error);

  const name = paymentProviderSpec(body.provider)?.name ?? body.provider;
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: staff.userId,
    type: 'payment_config',
    detail: `${name}: configuración guardada · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ providers: await getPaymentStatus() });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-payments-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireOwner();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;
  if (!isPaymentProviderId(body.provider)) return jsonError(400, 'Proveedor desconocido.');

  const ok = await activatePaymentProvider(body.provider);
  if (!ok) return jsonError(400, 'Ese proveedor no tiene configuración todavía.');

  const name = paymentProviderSpec(body.provider)?.name ?? body.provider;
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: staff.userId,
    type: 'payment_config',
    detail: `${name}: activado como servicio de cobros · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ providers: await getPaymentStatus() });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-payments-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireOwner();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;
  if (!isPaymentProviderId(body.provider)) return jsonError(400, 'Proveedor desconocido.');

  const ok = await deletePaymentConfig(body.provider);
  if (!ok) return jsonError(404, 'No hay configuración que borrar.');

  const name = paymentProviderSpec(body.provider)?.name ?? body.provider;
  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: staff.userId,
    type: 'payment_config',
    detail: `${name}: configuración eliminada · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ providers: await getPaymentStatus() });
}
