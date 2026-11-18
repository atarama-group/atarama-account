// GET /api/auth/me — datos de la sesión activa (requiere cookie válida)
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { guardApi, jsonError } from '@/lib/auth/guard';

export async function GET(request: NextRequest) {
  // v6.8: límite GENEROSO (es el endpoint que el panel consulta al abrir
  // cualquier página) — hasta ahora sin límite, un script con sesión podía
  // martillarlo sin llegar a 429.
  const blocked = await guardApi(request, 'auth-me', 120, 60 * 1000);
  if (blocked) return blocked;
  const userId = await getSessionUserId();
  if (!userId) return jsonError(401, 'Sin sesión activa.');

  const user = await db.user.findUnique({
    where: { id: userId },
    // nunca exponemos el hash; el estado del correo alimenta el recordatorio
    // de «agrega tu correo» en Seguridad (solo si no lo marcó como opt-out).
    select: {
      username: true,
      role: true,
      createdAt: true,
      email: true,
      emailVerifiedAt: true,
      emailOptOut: true,
    },
  });
  if (!user) return jsonError(401, 'Sin sesión activa.');

  return NextResponse.json(user);
}
