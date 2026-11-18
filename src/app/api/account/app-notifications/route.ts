// GET  /api/account/app-notifications — las notificaciones que las APPS
//                                    hermanas dejaron en esta cuenta (las
//                                    últimas 50 + cuántas sin leer).
// POST /api/account/app-notifications — marca TODAS como leídas { } (sin
//                                    cuerpo necesario).
//
// La lista la pinta Panel → Conectadas → «Notificaciones de apps». Las
// notificaciones son de la propia cuenta: el userId sale SIEMPRE de la
// sesión — un id ajeno no existe para esta ruta.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'app-notifications-list', 60, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const [rows, unread] = await Promise.all([
    db.appNotification.findMany({
      where: { userId: session.userId },
      orderBy: { createdAt: 'desc' },
      take: 50,
      select: {
        id: true,
        clientId: true,
        appName: true,
        kind: true,
        title: true,
        body: true,
        url: true,
        readAt: true,
        createdAt: true,
      },
    }),
    db.appNotification.count({ where: { userId: session.userId, readAt: null } }),
  ]);
  return NextResponse.json({ notifications: rows, unread });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'app-notifications-read', 30, 60 * 1000);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const res = await db.appNotification.updateMany({
    where: { userId: session.userId, readAt: null },
    data: { readAt: new Date() },
  });
  return NextResponse.json({ ok: true, marked: res.count });
}
