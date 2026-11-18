// POST /api/account/export — el usuario descarga TODOS sus datos en un ZIP:
// datos.json (toda la cuenta, sesiones, actividad, créditos, comprobantes con
// sus fotos, apps conectadas, estado de correos) + los binarios como archivos.
// Un solo punto, rate-limitado (armar el ZIP cuesta memoria), con testigo en
// el historial. El detalle de qué se incluye y qué NO (secretos) vive en
// buildUserExport (src/lib/export.ts) y queda escrito dentro del propio JSON.
import { NextRequest, NextResponse } from 'next/server';
import { zipSync, strToU8 } from 'fflate';
import { guardApi, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { logActivity } from '@/lib/auth/activity';
import { notify } from '@/lib/notify';
import { buildUserExport } from '@/lib/export';

const LIMIT = 5; // por IP: el export es pesado; 5 por ventana es de sobra
const WINDOW_MS = 10 * 60 * 1000;

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'account-export', LIMIT, WINDOW_MS);
  if (blocked) return blocked;
  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const [me, data] = await Promise.all([
    db.user.findUnique({ where: { id: session.userId }, select: { username: true } }),
    buildUserExport(session.userId).catch((err: unknown) => {
      if ((err as Error).message === 'user-not-found') return null;
      console.error('[account/export] no se pudo armar el export:', err);
      return 'error' as const;
    }),
  ]);
  if (!me || !data || data === 'error') {
    if (data !== 'error') return jsonError(401, 'Sin sesión activa.');
    return jsonError(500, 'No se pudieron reunir tus datos ahora mismo. Inténtalo de nuevo.');
  }

  const zip = zipSync({
    'datos.json': strToU8(JSON.stringify(data.json, null, 2)),
    ...Object.fromEntries(data.files.map((f) => [f.name, f.bytes])),
  });

  const safe = me.username.replace(/[^a-zA-Z0-9_-]/g, '_').slice(0, 32) || 'usuario';
  const day = new Date().toISOString().slice(0, 10).replace(/-/g, '');
  await logActivity({
    userId: session.userId,
    type: 'data_export',
    detail: `Descargaste todos tus datos (ZIP con datos.json + ${data.files.length} archivo(s))`,
    ip: clientIp(request),
    userAgent: (request.headers.get('user-agent') ?? '').slice(0, 200),
  });
  // Aviso de seguridad (v6.9): alguien descargó TODOS los datos de la cuenta.
  void notify({ userId: session.userId, kind: 'data_exported' });

  return new NextResponse(new Uint8Array(zip), {
    status: 200,
    headers: {
      'Content-Type': 'application/zip',
      'Content-Disposition': `attachment; filename="atarama-${safe}-datos-${day}.zip"`,
      'Cache-Control': 'no-store',
    },
  });
}
