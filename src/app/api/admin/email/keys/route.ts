// /api/admin/email/keys — claves de envío para las apps hermanas del grupo.
//   GET    → lista de claves (nombre, prefijo, uso; NUNCA la cruda ni el hash).
//   POST   { name } → crea la clave y devuelve la CRUDA una única vez.
//   DELETE { id }   → revoca (la clave deja de funcionar al instante).
//
// Solo owner/admin (canManageConfig): son las llaves con las que CUALQUIER app
// del grupo puede gastar la cuota del proveedor de correo. La cruda vive solo
// en la respuesta del POST — en la BD hay un hash SHA-256 y un prefijo.
// Cada alta/revocación queda en el historial (email_key).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageConfig } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { listAppKeys, createAppKey, revokeAppKey } from '@/lib/email/appkeys';

const LIMIT_READ = 30;
const LIMIT_WRITE = 10;
const WINDOW_MS = 60 * 1000;

const createSchema = z.strictObject({ name: z.string().min(2).max(64) });
const revokeSchema = z.strictObject({ id: z.string().min(6).max(64) });

/** Sesión válida + rol con permiso de configuración, fresco desde la BD. */
async function requireConfigStaff(): Promise<{ username: string; userId: string } | NextResponse> {
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true, role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageConfig(me.role)) {
    return jsonError(403, 'Solo el owner y los admins gestionan las claves de envío.');
  }
  return { username: me.username, userId: session.userId };
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-keys', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireConfigStaff();
  if (staff instanceof NextResponse) return staff;

  return NextResponse.json({ keys: await listAppKeys() });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-keys-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireConfigStaff();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, createSchema);
  if (body instanceof NextResponse) return body;

  const created = await createAppKey(body.name, staff.username);
  if (!created.ok) return jsonError(400, created.error);

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: staff.userId,
    type: 'email_key',
    detail: `Clave "${body.name}" creada para una app hermana · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ key: created.key, keys: created.keys });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-keys-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const staff = await requireConfigStaff();
  if (staff instanceof NextResponse) return staff;

  const body = await parseBody(request, revokeSchema);
  if (body instanceof NextResponse) return body;

  const revoked = await revokeAppKey(body.id);
  if (!revoked.ok) return jsonError(404, 'La clave no existe o ya estaba revocada.');

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId: staff.userId,
    type: 'email_key',
    detail: `Clave "${revoked.name}" revocada: la app deja de poder enviar · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ keys: await listAppKeys() });
}
