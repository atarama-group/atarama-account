// POST /api/auth/login — entra con username + contraseña
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { verifyPassword, DUMMY_HASH } from '@/lib/auth/password';
import { loginSchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError } from '@/lib/auth/guard';

// Anti fuerza bruta: máx. 10 intentos por IP cada 5 minutos.
const LIMIT = 10;
const WINDOW_MS = 5 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = guardApi(request, 'login', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, loginSchema);
  if (body instanceof NextResponse) return body;

  const user = await db.user.findUnique({ where: { username: body.username } });

  // Si el usuario no existe comparamos contra un hash ficticio:
  // el tiempo de respuesta no delata qué usernames existen.
  const valid = await verifyPassword(body.password, user?.passwordHash ?? DUMMY_HASH);

  if (!user || !valid) return jsonError(401, 'Usuario o contraseña incorrectos.');

  await createSession(user.id);
  return NextResponse.json({ username: user.username });
}
