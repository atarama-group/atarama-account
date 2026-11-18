// GET  /api/account/notify-prefs — las preferencias de notificación del
//                              usuario (qué categorías llegan por correo).
// POST /api/account/notify-prefs — cambia { money?, support?, apps? }.
//
// La categoría SEGURIDAD no está aquí: esos avisos salen SIEMPRE
// (transaccionales en send.ts) — no se ofrecen como interruptor porque son
// la alarma de la casa. La decisión vive en src/lib/notify.ts.
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';

const LIMIT = 30;
const WINDOW_MS = 60 * 1000;

async function prefsOf(userId: string) {
  const u = await db.user.findUnique({
    where: { id: userId },
    select: { notifyMoney: true, notifySupport: true, notifyApps: true },
  });
  return { money: u?.notifyMoney ?? true, support: u?.notifySupport ?? true, apps: u?.notifyApps ?? true };
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'notify-prefs-get', LIMIT, WINDOW_MS);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  return NextResponse.json(await prefsOf(session.userId));
}

const bodySchema = z.strictObject({
  money: z.boolean().optional(),
  support: z.boolean().optional(),
  apps: z.boolean().optional(),
});

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'notify-prefs-set', LIMIT, WINDOW_MS);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, 'Cuerpo inválido.');
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return jsonError(400, 'Preferencias inválidas: money/support/apps son booleanos.');
  const body = parsed.data;
  if (body.money === undefined && body.support === undefined && body.apps === undefined) {
    return jsonError(400, 'No hay nada que cambiar.');
  }

  const data: { notifyMoney?: boolean; notifySupport?: boolean; notifyApps?: boolean } = {};
  if (body.money !== undefined) data.notifyMoney = body.money;
  if (body.support !== undefined) data.notifySupport = body.support;
  if (body.apps !== undefined) data.notifyApps = body.apps;
  await db.user.update({ where: { id: session.userId }, data });

  const labels = Object.entries(data).map(([k, v]) => `${k}=${v ? 'on' : 'off'}`).join(', ');
  await logActivity({
    userId: session.userId,
    type: 'notify_prefs',
    detail: `Preferencias de notificación: ${labels}`,
  });

  return NextResponse.json(await prefsOf(session.userId));
}
