// POST /api/apps/notifications — INGESTA de notificaciones de las APPS
// HERMANAS (v6.9): una app con OIDC deja un aviso dirigido a una cuenta que
// la autorizó, y Atarama Account lo guarda (Panel → Conectadas →
// «Notificaciones de apps»), lo registra en el historial y — si el usuario
// tiene la categoría de apps activada (notifyApps) — lo manda por correo.
//
// AUTENTICACIÓN: HTTP Basic con el client_id y el client_secret de la app
//   (Authorization: Basic base64(clientId:clientSecret)). El secreto vive
//   SOLO como hash SHA-256 en la BD (igual que EmailAppKey): la comparación
//   es timing-safe. Solo apps ACTIVAS.
//
// REGLAS ANTI-ABUSO:
//  · La cuenta destinataria DEBE haber autorizado a ESTA app (fila de
//    OidcAuthorization): ninguna app puede escribir en cuentas que nunca la
//    usaron. El «no autorizada» y el «usuario inexistente» responden lo
//    MISMO (404 neutro): sin oráculo de usernames.
//  · Límite por IP (guardApi) y por APP (contador en memoria, 60/min): una
//    app desbocada no martillea la BD ni los buzones del grupo.
//  · Cuerpo estricto (zod strictObject): título ≤ 120, cuerpo ≤ 1000, URL
//    solo https, kind libre acotado. Todo lo que se guarda se muestra como
//    TEXTO en el panel y escapa en el correo (corporateEmail) — nada de HTML.
import { NextRequest, NextResponse } from 'next/server';
import { createHash, timingSafeEqual } from 'node:crypto';
import { z } from 'zod';
import { guardApi, jsonError } from '@/lib/auth/guard';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';

const LIMIT_IP = 120;
const WINDOW_MS = 60 * 1000;
const LIMIT_PER_APP = 60;

// Límite por app en memoria (mismo criterio que rate-limit.ts local): una
// fila por clientId, contador y ventana.
const perApp = new Map<string, { count: number; resetAt: number }>();
function perAppBlocked(clientId: string): boolean {
  const now = Date.now();
  const slot = perApp.get(clientId);
  if (!slot || now >= slot.resetAt) {
    perApp.set(clientId, { count: 1, resetAt: now + WINDOW_MS });
    return false;
  }
  slot.count += 1;
  return slot.count > LIMIT_PER_APP;
}

function basicCredentialsOf(request: NextRequest): { clientId: string; clientSecret: string } | null {
  const header = request.headers.get('authorization') ?? '';
  const m = /^Basic\s+(.+)$/i.exec(header);
  if (!m) return null;
  let decoded: string;
  try {
    decoded = Buffer.from(m[1], 'base64').toString('utf8');
  } catch {
    return null;
  }
  // El client_secret no lleva ':' (base64url al registrarse); el clientId tampoco.
  const sep = decoded.indexOf(':');
  if (sep <= 0 || sep === decoded.length - 1) return null;
  return { clientId: decoded.slice(0, sep), clientSecret: decoded.slice(sep + 1) };
}

const bodySchema = z.strictObject({
  username: z.string().trim().toLowerCase().min(3).max(32).regex(/^[a-z0-9._-]+$/).optional(),
  email: z.string().trim().toLowerCase().max(254).regex(/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/).optional(),
  title: z.string().trim().min(1).max(120),
  body: z.string().trim().min(1).max(1000),
  url: z.string().trim().max(300).regex(/^https:\/\/[^\s]+$/, 'La URL debe ser https').optional(),
  kind: z.string().trim().max(40).regex(/^[a-z0-9._-]+$/i).optional(),
});

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'apps-notifications-ingest', LIMIT_IP, WINDOW_MS);
  if (blocked) return blocked;

  // ── Credenciales de la app ─────────────────────────────────────────────────
  const creds = basicCredentialsOf(request);
  if (!creds) return jsonError(401, 'Falta la autenticación Basic de la app.');
  const client = await db.oidcClient.findUnique({ where: { clientId: creds.clientId } });
  if (!client || client.revokedAt) return jsonError(401, 'App desconocida o revocada.');
  if (perAppBlocked(client.clientId)) {
    return jsonError(429, 'Demasiadas notificaciones para esta app en el minuto.');
  }
  const incomingHash = createHash('sha256').update(creds.clientSecret).digest();
  const storedHash = Buffer.from(client.clientSecretHash, 'hex');
  if (incomingHash.length !== storedHash.length || !timingSafeEqual(incomingHash, storedHash)) {
    return jsonError(401, 'Credenciales de app incorrectas.');
  }

  // ── Cuerpo ─────────────────────────────────────────────────────────────────
  let raw: unknown;
  try {
    raw = await request.json();
  } catch {
    return jsonError(400, 'Cuerpo inválido.');
  }
  const parsed = bodySchema.safeParse(raw);
  if (!parsed.success) return jsonError(400, 'Notificación inválida: título ≤120, cuerpo ≤1000, url solo https, y UN destinatario (username o email).');
  const body = parsed.data;
  if (!body.username && !body.email) return jsonError(400, 'Falta el destinatario: username o email.');
  if (body.username && body.email) return jsonError(400, 'Un solo destinatario: username o email, no ambos.');

  // ── Destinatario + autorización ────────────────────────────────────────────
  const target = body.username
    ? await db.user.findUnique({ where: { username: body.username }, select: { id: true } })
    : await db.user.findUnique({ where: { email: body.email }, select: { id: true } });
  const authorized = target
    ? await db.oidcAuthorization.findUnique({
        where: { userId_clientId: { userId: target.id, clientId: client.clientId } },
        select: { id: true },
      })
    : null;
  // 404 neutro para «no existe», «no tiene email» y «nunca autorizó esta app»:
  // la app no puede distinguirlos (sin oráculo de usernames/correos).
  if (!target || !authorized) return jsonError(404, 'Destinatario no disponible.');

  // ── Guardar + avisar ───────────────────────────────────────────────────────
  const row = await db.appNotification.create({
    data: {
      userId: target.id,
      clientId: client.clientId,
      appName: client.name,
      kind: body.kind ?? 'general',
      title: body.title,
      body: body.body,
      url: body.url ?? '',
    },
  });
  await logActivity({
    userId: target.id,
    type: 'app_notification',
    detail: `La app «${client.name}» dejó un aviso: ${body.title}`,
  });
  // El correo respeta notifyApps y el dedup de notify(); guardar el aviso SI
  // EMPRE ocurre (el dedup solo silencia el correo, no la fila).
  await notify({
    userId: target.id,
    kind: 'app_notification',
    detail: client.name,
    appBody: body.body,
    url: body.url,
  });

  return NextResponse.json({ ok: true, id: row.id }, { status: 201 });
}
