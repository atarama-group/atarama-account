// PATCH /api/profile — el usuario edita SUS datos visibles: correo y cargo.
//   email → correo de la cuenta ('' = quitarlo; único entre todas las cuentas)
//   cargo → texto visible en el perfil ('' = quitarlo; máx. 80 caracteres)
// La unicidad del correo se comprueba aquí Y la respalda el índice único de la
// BD (P2002 → 409 claro). Cada cambio queda en el historial del propio usuario.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { profileUpdateSchema } from '@/lib/auth/validation';
import { logActivity } from '@/lib/auth/activity';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';

const LIMIT = 20; // anti abuso
const WINDOW_MS = 60 * 1000;

/** Error 4xx con el campo implicado: la UI lo pinta bajo el input correcto. */
function fieldError(status: number, field: 'email' | 'cargo', message: string): NextResponse {
  return NextResponse.json({ error: message, field }, { status });
}

export async function PATCH(request: NextRequest) {
  const blocked = await guardApi(request, 'profile-update', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, email: true, cargo: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');

  const body = await parseBody(request, profileUpdateSchema);
  if (body instanceof NextResponse) return body;

  const data: { email?: string | null; cargo?: string | null } = {};
  const changed: string[] = [];

  // ── Correo: '' = quitarlo; si se pone, único entre las demás cuentas ──────
  if (body.email !== undefined) {
    const email = body.email === '' ? null : body.email;
    if (email !== me.email) {
      if (email) {
        const taken = await db.user.findFirst({
          where: { email, id: { not: me.id } },
          select: { id: true },
        });
        if (taken) return fieldError(409, 'email', 'Ese correo ya está en otra cuenta.');
      }
      data.email = email;
      changed.push('correo');
    }
  }

  // ── Cargo: '' = quitarlo; texto libre de 1 a 80 caracteres ────────────────
  if (body.cargo !== undefined) {
    const cargo = body.cargo === '' ? null : body.cargo;
    if (cargo !== me.cargo) {
      data.cargo = cargo;
      changed.push('cargo');
    }
  }

  // El cliente solo envía cambios reales, pero por robustez: sin cambios, OK.
  if (changed.length === 0) {
    return NextResponse.json({ ok: true, user: { email: me.email, cargo: me.cargo } });
  }

  // Carrera: el índice único decide. P2002 → 409 claro por campo, nunca 500.
  let updated: { email: string | null; cargo: string | null };
  try {
    updated = await db.user.update({
      where: { id: me.id },
      data,
      select: { email: true, cargo: true },
    });
  } catch (error) {
    if ((error as { code?: string }).code === 'P2002') {
      return fieldError(409, 'email', 'Ese correo ya está en otra cuenta.');
    }
    throw error;
  }

  await logActivity({
    userId: me.id,
    type: 'profile_updated',
    detail: `Actualizaste ${changed.join(' y ')}`,
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });

  return NextResponse.json({ ok: true, user: updated, changed });
}
