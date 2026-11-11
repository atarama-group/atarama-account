// GET /api/auth/activity — últimos eventos de la cuenta (Seguridad → Historial).
// Todo se escribe con el helper único logActivity(); aquí solo se lee.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { guardApi, jsonError } from '@/lib/auth/guard';

const LIMIT_API = 60; // anti abuso del listado
const WINDOW_MS = 60 * 1000;
const TAKE = 25; // últimos eventos mostrados

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'activity-list', LIMIT_API, WINDOW_MS);
  if (blocked) return blocked;

  const userId = await getSessionUserId();
  if (!userId) return jsonError(401, 'Sin sesión activa.');

  const events = await db.activityLog.findMany({
    where: { userId },
    select: { id: true, type: true, detail: true, ip: true, createdAt: true },
    orderBy: { createdAt: 'desc' },
    take: TAKE,
  });

  return NextResponse.json({ events });
}
