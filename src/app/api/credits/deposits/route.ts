// POST /api/credits/deposits — el usuario sube el comprobante de una recarga
// EXTERNA por Yape/Plin (envió dinero al número del grupo desde su app
// bancaria peruana). Multipart: campo `image` (foto real: JPG/PNG/WEBP por
// magic bytes, ≤ 5 MB) + `description` (qué envió, ≤ 300 chars). El ticket
// nace 'pending': queda «En revisión» hasta que un owner/admin lo revise.
// GET — el número configurado (si la función está activa) + mis tickets con
// su estado; el usuario NUNCA re-descarga la imagen por aquí (la foto es
// material de auditoría del staff).
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import {
  DEPOSIT_DESCRIPTION_MAX,
  DEPOSIT_IMAGE_MAX_BYTES,
  DEPOSIT_MAX_PENDING,
  externalDepositConfig,
  sniffImageMime,
} from '@/lib/deposits';

const LIMIT = 10; // anti abuso: el límite REAL es el cap de 3 pendientes por
// usuario (después de revisar, vuelve). El rate limit solo corta spam.
const WINDOW_MS = 10 * 60 * 1000;

export async function GET() {
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const cfg = await externalDepositConfig();
  const deposits = await db.depositTicket.findMany({
    where: { userId: session.userId },
    orderBy: { createdAt: 'desc' },
    take: 20,
    select: {
      id: true,
      status: true,
      amountCents: true,
      description: true,
      createdAt: true,
      reviewedAt: true,
    },
  });
  return NextResponse.json({ ...cfg, deposits });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'credits-deposit', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const cfg = await externalDepositConfig();
  if (!cfg.enabled) {
    return jsonError(403, 'La recarga externa no está disponible.');
  }
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, suspendedAt: true },
  });
  if (!me || me.suspendedAt) return jsonError(401, 'Sin sesión activa.');

  // Cap de cola: máximo 3 pendientes por usuario (después de revisar, vuelve).
  const pending = await db.depositTicket.count({
    where: { userId: me.id, status: 'pending' },
  });
  if (pending >= DEPOSIT_MAX_PENDING) {
    return jsonError(
      429,
      `Tienes ${pending} comprobantes sin revisar. Espera la revisión antes de subir otro.`,
    );
  }

  // Corte temprano antes de parsear: nada de subir cuerpos gigantes.
  const contentLength = Number(request.headers.get('content-length') ?? 0);
  if (contentLength > DEPOSIT_IMAGE_MAX_BYTES + 64_000) {
    return jsonError(400, 'La foto supera los 5 MB.');
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, 'No se pudo leer el formulario.');
  }
  const file = form.get('image');
  const descriptionRaw = form.get('description');
  if (!(file instanceof File) || file.size === 0) {
    return jsonError(400, 'Adjunta la foto del comprobante.');
  }
  if (file.size > DEPOSIT_IMAGE_MAX_BYTES) {
    return jsonError(400, 'La foto supera los 5 MB.');
  }
  const description =
    typeof descriptionRaw === 'string'
      ? descriptionRaw.trim().slice(0, DEPOSIT_DESCRIPTION_MAX)
      : '';

  const buf = Buffer.from(await file.arrayBuffer());
  const mime = sniffImageMime(buf);
  if (!mime) {
    return jsonError(400, 'La foto debe ser un JPG, PNG o WEBP real y legible.');
  }

  const ticket = await db.depositTicket.create({
    data: { userId: me.id, image: buf, mimeType: mime, description },
    select: { id: true, status: true, createdAt: true },
  });
  await logActivity({
    userId: me.id,
    type: 'credit_deposit',
    detail: 'Subiste un comprobante de recarga externa (Yape/Plin): en revisión',
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });
  return NextResponse.json({ ok: true, deposit: ticket }, { status: 201 });
}
