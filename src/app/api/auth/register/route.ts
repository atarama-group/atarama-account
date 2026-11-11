// POST /api/auth/register — crea la cuenta (username + contraseña generada por el sistema)
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { createSession } from '@/lib/auth/session';
import { hashPassword } from '@/lib/auth/password';
import { registerSchema, RESERVED_USERNAMES } from '@/lib/auth/validation';
import { roleForUsername } from '@/lib/auth/roles';
import { guardApi, parseBody, jsonError } from '@/lib/auth/guard';

// Anti abuso: máx. 5 registros por IP cada 10 minutos.
const LIMIT = 5;
const WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = guardApi(request, 'register', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, registerSchema);
  if (body instanceof NextResponse) return body;

  const username = body.username;
  // Reservados y ocupados devuelven el MISMO error: no se filtra información.
  if (RESERVED_USERNAMES.has(username)) return jsonError(409, 'Ese username no está disponible.');
  const exists = await db.user.findUnique({ where: { username } });
  if (exists) return jsonError(409, 'Ese username no está disponible.');

  // "owner" es el único username que nace owner (bootstrap del dueño).
  const user = await db.user.create({
    data: {
      username,
      passwordHash: await hashPassword(body.password),
      role: roleForUsername(username),
    },
  });

  await createSession(user.id); // cuenta creada → sesión iniciada
  return NextResponse.json({ username: user.username, role: user.role }, { status: 201 });
}
