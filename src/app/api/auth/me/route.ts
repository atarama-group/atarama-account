// GET /api/auth/me — datos de la sesión activa (requiere cookie válida)
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { jsonError } from '@/lib/auth/guard';

export async function GET() {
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
