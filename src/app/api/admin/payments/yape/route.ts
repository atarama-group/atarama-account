// /api/admin/payments/yape — el número Yape/Plin de la recarga EXTERNA.
//   GET    → estado (owner/admin): número configurado y si viene del panel o
//            del respaldo del entorno.
//   PATCH  { yapePhone } → guarda (SOLO OWNER; '' = desactivar la función).
// El número vive en la tabla DepositConfig (fila única 'main'): el owner lo
// cambia desde el panel SIN tocar el .env — en entornos desechables la
// variable del entorno se pierde y la sección desaparecía para los usuarios.
// Escribir la configuración de COBROS es acción sensible: con 2FA activa del
// owner vuelve a pedir el segundo factor (verifyStepUp, docs/2fa-acciones-
// sensibles.md — el primer ítem que sale de la «fase 2»).
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { canManageConfig } from '@/lib/auth/roles';
import { stepUpCodeSchema } from '@/lib/auth/validation';
import { guardApi, parseBody, jsonError, clientIp } from '@/lib/auth/guard';
import { logActivity, activityDetail } from '@/lib/auth/activity';
import { describeUserAgent } from '@/lib/user-agent';
import { verifyStepUp } from '@/lib/stepup';

const LIMIT_READ = 30;
const LIMIT_WRITE = 10;
const WINDOW_MS = 60 * 1000;

// Dígitos y espacios (se normaliza quitando espacios): números peruanos de
// 9 dígitos, pero se acepta 6-15 por si el grupo cambia de país/app.
const yapeSchema = z.object({
  yapePhone: z
    .string()
    .trim()
    .max(24)
    .regex(/^$|^[0-9 ]{6,24}$/, 'El número lleva solo dígitos (6 a 15).'),
  // Step-up: con 2FA activa del owner, cambiar el número de cobro pide código.
  code: stepUpCodeSchema,
});

async function staff() {
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true, twoFactorEnabled: true, twoFactorSecret: true },
  });
  if (!me) return jsonError(401, 'Sin sesión activa.');
  if (!canManageConfig(me.role)) {
    return jsonError(403, 'Solo el owner y los admins ven la configuración de cobros.');
  }
  return { me } as const;
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'yape-read', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;
  const who = await staff();
  if (who instanceof NextResponse) return who;

  const row = await db.depositConfig.findUnique({ where: { id: 'main' } });
  const phone = (row ? row.yapePhone : (process.env.YAPE_PHONE ?? '')).trim();
  return NextResponse.json({
    yapePhone: phone,
    enabled: phone !== '',
    fromPanel: Boolean(row), // false = aún usa el respaldo del .env
    // El respaldo del entorno, visible para el owner: si puso la variable en
    // el .env y la sección no aparece, aquí ve de una lo que el proceso cargó.
    envYapePhone: (process.env.YAPE_PHONE ?? '').trim(),
  });
}

export async function PATCH(request: NextRequest) {
  const blocked = await guardApi(request, 'yape-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;
  const who = await staff();
  if (who instanceof NextResponse) return who;
  const { me } = who;
  if (me.role !== 'owner') {
    return jsonError(403, 'Solo el owner configura el número de cobro externo.');
  }

  const body = await parseBody(request, yapeSchema);
  if (body instanceof NextResponse) return body;

  // Step-up del owner: el número dirige DINERO de los usuarios; con 2FA
  // activa, una sesión robada no basta para cambiarlo.
  const stepUp = await verifyStepUp(me, body.code);
  if (!stepUp.ok) return jsonError(403, stepUp.error);

  const phone = body.yapePhone.replace(/ /g, '');
  await db.depositConfig.upsert({
    where: { id: 'main' },
    update: { yapePhone: phone, updatedBy: me.username },
    create: { id: 'main', yapePhone: phone, updatedBy: me.username },
  });

  const ip = clientIp(request);
  const userAgent = request.headers.get('user-agent') ?? '';
  await logActivity({
      admin: true,
    userId: me.id,
    type: 'payment_config',
    detail: phone
      ? `Número Yape/Plin de recarga externa: ${phone}`
      : 'Recarga externa Yape/Plin DESACTIVADA',
    ip,
    userAgent,
  });
  return NextResponse.json({ ok: true, yapePhone: phone, enabled: phone !== '' });
}
