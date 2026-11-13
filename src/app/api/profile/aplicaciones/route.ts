// GET/DELETE /api/profile/aplicaciones — «Aplicaciones conectadas».
//   GET    → las apps a las que esta cuenta dio permiso para entrar con su
//            cuenta de Atarama Account (nombre, primera y última vez).
//   DELETE → desconectar UNA { clientId }: borra la autorización y revoca los
//            access tokens vivos de esa app para este usuario. Como Google:
//            la app deja de poder entrar hasta que el usuario la autorice de
//            nuevo (y entonces vuelve a salir el consentimiento).
// El userId SIEMPRE sale de la cookie: cada uno solo ve y toca lo suyo.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { listAuthorizations, revokeAuthorization } from '@/lib/oidc/flow';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

const LIMIT = 30; // anti abuso del listado y del desconectado
const WINDOW_MS = 60 * 1000;

const disconnectSchema = z.object({
  clientId: z.string().min(8).max(48),
});

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'connected-apps', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const userId = await getSessionUserId();
  if (!userId) return jsonError(401, 'Sin sesión activa.');

  const rows = await listAuthorizations(userId);
  // Nombre vigente de cada app. Si la app fue revocada o borrada, la
  // autorización quedó huérfana: NO se muestra (y si llega un DELETE por su
  // clientId, revokeAuthorization la limpia de todos modos).
  const clients = await db.oidcClient.findMany({
    where: { clientId: { in: rows.map((r) => r.clientId) }, revokedAt: null },
    select: { clientId: true, name: true },
  });
  const nameOf = new Map(clients.map((c) => [c.clientId, c.name]));

  return NextResponse.json({
    apps: rows
      .filter((r) => nameOf.has(r.clientId))
      .map((r) => ({
        clientId: r.clientId,
        name: nameOf.get(r.clientId) ?? '',
        firstAuthorizedAt: r.firstAuthorizedAt,
        lastAuthorizedAt: r.lastAuthorizedAt,
      })),
  });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'connected-apps-revoke', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const userId = await getSessionUserId();
  if (!userId) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, disconnectSchema);
  if (body instanceof NextResponse) return body;

  // Nombre para el historial (antes de borrar: si ya no existe, genérico).
  const client = await db.oidcClient.findUnique({
    where: { clientId: body.clientId },
    select: { name: true },
  });
  const name = client?.name ?? 'una aplicación';

  const connected = await revokeAuthorization(body.clientId, userId);
  if (!connected) return jsonError(404, 'Esa aplicación no estaba conectada.');

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
    userId,
    type: 'oidc_disconnect',
    detail: `Desconectaste «${name}» — ya no podrá entrar con tu cuenta hasta que la autorices de nuevo · ${activityDetail(describeUserAgent(userAgent), ip)}`,
    ip,
    userAgent,
  });
  return NextResponse.json({ ok: true });
}
