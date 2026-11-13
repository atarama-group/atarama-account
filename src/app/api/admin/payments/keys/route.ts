// /api/admin/payments/keys — LISTADO de las claves de cobro de las apps.
// Espejo de /api/admin/email/keys: desde que existe Admin · Aplicaciones, las
// claves NO se crean ni se revocan aquí — cada app registrada recibe SU clave
// de pago automáticamente (revocar la app revoca la clave). Visor read-only
// para owner y admins.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageConfig } from '@/lib/auth/roles';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { listPaymentKeys } from '@/lib/payments/appkeys';

const LIMIT_READ = 30;
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'admin-payments-keys', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { role: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageConfig(me.role)) {
    return jsonError(403, 'Solo el owner y los admins ven las claves de cobro.');
  }

  return NextResponse.json({ keys: await listPaymentKeys() });
}
