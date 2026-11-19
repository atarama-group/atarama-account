// GET / POST / DELETE /api/profile/photo — la foto de perfil vive EN la base
// de datos (columna bytea): sin discos, buckets ni servicios externos.
//   GET    → los bytes de la foto de quien llama, con el MIME real guardado al
//            subir. Cacheable en privado y invalidable con ?v=photoUpdatedAt.
//   POST   → sube o reemplaza (multipart con campo "photo"). Se comprueba el
//            tamaño Y LA MAGIA del archivo: el mime que declara el cliente no
//            es de fiar, el tipo se deduce de los bytes (PNG, JPEG o WEBP).
//   DELETE → quita la foto.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { logActivity } from '@/lib/auth/activity';
import { guardApi, jsonError, clientIp, multipartCapped } from '@/lib/auth/guard';

const MAX_BYTES = 512 * 1024; // 512 KB por foto: de sobra para un avatar
const LIMIT_READ = 120; // el <img> pide esto en cada visita del panel
const LIMIT_WRITE = 10; // subir/quitar: pocas veces por minuto
const WINDOW_MS = 60 * 1000;

/** Deduce el tipo REAL de la imagen por sus primeros bytes. null = no es imagen. */
function sniffImage(b: Uint8Array): 'image/png' | 'image/jpeg' | 'image/webp' | null {
  if (b.length < 12) return null;
  // PNG: 89 50 4E 47
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47) return 'image/png';
  // JPEG: FF D8 FF
  if (b[0] === 0xff && b[1] === 0xd8 && b[2] === 0xff) return 'image/jpeg';
  // WEBP: "RIFF" .... "WEBP"
  if (
    b[0] === 0x52 && b[1] === 0x49 && b[2] === 0x46 && b[3] === 0x46 &&
    b[8] === 0x57 && b[9] === 0x45 && b[10] === 0x42 && b[11] === 0x50
  ) {
    return 'image/webp';
  }
  return null;
}

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'photo-read', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { photo: true, photoType: true },
  });
  if (!user || !user.photo || !user.photoType) {
    return jsonError(404, 'Este usuario no tiene foto de perfil.');
  }

  const bytes = new Uint8Array(user.photo);
  return new NextResponse(bytes, {
    status: 200,
    headers: {
      'Content-Type': user.photoType,
      'Content-Length': String(bytes.byteLength),
      'Cache-Control': 'private, max-age=60',
      'X-Content-Type-Options': 'nosniff',
    },
  });
}

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'photo-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  // Tope ANTES de parsear: request.formData() buffera el cuerpo COMPLETO en
  // memoria, y sin este check un POST multipart gigantesco lo haría por gusto
  // (auto-DoS barato). multipartCapped también rechaza el chunked SIN
  // content-length, que era el burladero del check anterior. 600 KB deja
  // margen de sobra para los 512 KB + multipart.
  if (!multipartCapped(request, 600 * 1024)) {
    return jsonError(413, 'La foto supera el máximo de 512 KB.');
  }

  let form: FormData;
  try {
    form = await request.formData();
  } catch {
    return jsonError(400, 'Formulario inválido.');
  }
  const file = form.get('photo');
  if (!(file instanceof File)) return jsonError(400, 'Falta el archivo de la foto.');

  if (file.size > MAX_BYTES) {
    return jsonError(413, 'La foto supera el máximo de 512 KB.');
  }

  const bytes = new Uint8Array(await file.arrayBuffer());
  const type = sniffImage(bytes);
  if (!type) {
    return jsonError(415, 'Solo aceptamos imágenes PNG, JPG o WEBP.');
  }

  await db.user.update({
    where: { id: session.userId },
    data: { photo: bytes, photoType: type, photoUpdatedAt: new Date() },
  });

  await logActivity({
    userId: session.userId,
    type: 'profile_updated',
    detail: 'Actualizaste tu foto de perfil',
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });

  return NextResponse.json({ ok: true, photoType: type, size: bytes.byteLength });
}

export async function DELETE(request: NextRequest) {
  const blocked = await guardApi(request, 'photo-write', LIMIT_WRITE, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { photo: true },
  });
  if (!user || !user.photo) return jsonError(404, 'No hay foto que quitar.');

  await db.user.update({
    where: { id: session.userId },
    data: { photo: null, photoType: null, photoUpdatedAt: new Date() },
  });

  await logActivity({
    userId: session.userId,
    type: 'profile_updated',
    detail: 'Quitaste tu foto de perfil',
    ip: clientIp(request),
    userAgent: request.headers.get('user-agent') ?? '',
  });

  return NextResponse.json({ ok: true });
}
