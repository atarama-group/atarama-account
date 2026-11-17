// /api/admin/aplicaciones — registro de apps hermanas (SOLO el owner).
//   GET    → lista de apps con su clave de email enlazada (sin secretos).
//   POST   { name, redirectUris } → registra la app: crea el cliente OIDC y
//            SU clave de correo en la misma transacción. Devuelve UNA sola
//            vez el client_secret y la clave email (la BD guarda solo hashes).
//   PUT    { id, redirectUris }  → cambia las URLs de retorno.
//   PUT    { id, action: "rotate-secret" } → nuevo client_secret (UNA vez).
//   DELETE { id } → revoca la app: cliente, clave email y tokens, al instante.
//
// Cada cambio queda en el historial (oidc_app). Las apps aquí registradas
// inician sesión con Atarama Account (OIDC) y envían su correo por aquí.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageApps } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import {
  listApps,
  registerApp,
  updateRedirectUris,
  rotateSecret,
  revokeApp,
} from '@/lib/oidc/clients';

const LIMIT_READ = 30;
const LIMIT_WRITE = 10;
const WINDOW_MS = 60 * 1000;

const registerSchema = z.strictObject({
  name: z.string().min(2).max(64),
  redirectUris: z.array(z.string().max(300)).min(1).max(10),
});
const updateSchema = z.strictObject({
  id: z.string().min(6).max(64),
  action: z.literal('rotate-secret').optional(),
  redirectUris: z.array(z.string().max(300)).min(1).max(10).optional(),
});
const revokeSchema = z.strictObject({ id: z.string().min(6).max(64) });

/** Sesión válida + OWNER fresco desde la BD (los admins no gestionan apps). */
async function requireOwner(): Promise<{ username: string; userId: string } | NextResponse> {
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true, role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageApps(me.role)) {
    return jsonError(403, 'Solo el owner registra y gestiona las Aplicaciones.');
  }
  return { username: me.username, userId: session.userId };
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-apps', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;
  const owner = await requireOwner();
  if (owner instanceof NextResponse) return owner;
  return NextResponse.json({ apps: await listApps() });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-apps-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;
  const owner = await requireOwner();
  if (owner instanceof NextResponse) return owner;

  const body = await parseBody(request, registerSchema);
  if (body instanceof NextResponse) return body;

  const created = await registerApp(body.name, body.redirectUris, owner.username);
  if (!created.ok) return jsonError(400, created.error);

  await logActivity({
      admin: true,
    userId: owner.userId,
    type: 'oidc_app',
    detail: `App "${body.name}" registrada: login + clave de email + clave de cobro — client_id ${created.app.clientId} · ${activityDetail(describeUserAgent(request.headers.get('user-agent') ?? ''), clientIp(request))}`,
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });
  return NextResponse.json({
    app: created.app,
    clientSecret: created.clientSecret, // UNA sola vez
    emailKey: created.emailKey,         // UNA sola vez
    paymentKey: created.paymentKey,     // UNA sola vez (cobros en USD)
    apps: await listApps(),
  });
}

export async function PUT(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-apps-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;
  const owner = await requireOwner();
  if (owner instanceof NextResponse) return owner;

  const body = await parseBody(request, updateSchema);
  if (body instanceof NextResponse) return body;

  if (body.action === 'rotate-secret') {
    const rotated = await rotateSecret(body.id);
    if (!rotated.ok) return jsonError(404, rotated.error);
    await logActivity({
      admin: true,
      userId: owner.userId,
      type: 'oidc_app',
      detail: `Secreto de cliente rotado para una app: el anterior deja de valer · ${activityDetail(describeUserAgent(request.headers.get('user-agent') ?? ''), clientIp(request))}`,
      ip: clientIp(request),
      userAgent: request.headers.get('user-agent') ?? '',
    });
    return NextResponse.json({ clientSecret: rotated.clientSecret, apps: await listApps() });
  }

  if (!body.redirectUris) return jsonError(400, 'Indica las URLs de retorno.');
  const updated = await updateRedirectUris(body.id, body.redirectUris);
  if (!updated.ok) return jsonError(400, updated.error);
  await logActivity({
      admin: true,
    userId: owner.userId,
    type: 'oidc_app',
    detail: `URLs de retorno actualizadas para "${updated.app.name}" (${updated.app.redirectUris.length}) · ${activityDetail(describeUserAgent(request.headers.get('user-agent') ?? ''), clientIp(request))}`,
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });
  return NextResponse.json({ app: updated.app, apps: await listApps() });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-apps-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;
  const owner = await requireOwner();
  if (owner instanceof NextResponse) return owner;

  const body = await parseBody(request, revokeSchema);
  if (body instanceof NextResponse) return body;

  const revoked = await revokeApp(body.id);
  if (!revoked.ok) return jsonError(404, 'La app no existe o ya estaba revocada.');

  await logActivity({
      admin: true,
    userId: owner.userId,
    type: 'oidc_app',
    detail: `App "${revoked.name}" revocada: sin login federado ni envío de correo · ${activityDetail(describeUserAgent(request.headers.get('user-agent') ?? ''), clientIp(request))}`,
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });
  return NextResponse.json({ apps: await listApps() });
}
