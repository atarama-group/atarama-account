// /api/admin/email/keys — LISTADO de las claves de envío de las apps hermanas.
//   GET → lista de claves (nombre, prefijo, uso; NUNCA la cruda ni el hash).
//
// Desde que existe Admin · Aplicaciones, las claves NO se crean ni se revocan
// aquí: cada app registrada recibe SU clave automáticamente (y revocar la app
// revoca la clave). Este listado queda como visor read-only para owner y
// admins; el alta/revocación vive en /api/admin/aplicaciones (solo owner).
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageConfig } from '@/lib/auth/roles';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { listAppKeys } from '@/lib/email/appkeys';

const LIMIT_READ = 30;
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-email-keys', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageConfig(me.role)) {
    return jsonError(403, 'Solo el owner y los admins ven las claves de envío.');
  }

  return NextResponse.json({ keys: await listAppKeys() });
}
