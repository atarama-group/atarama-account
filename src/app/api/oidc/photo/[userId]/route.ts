// /api/oidc/photo/[userId] — la foto de perfil para las APPS HERMANAS.
// El claim `picture` del id_token/userinfo apunta aquí con una firma HMAC
// expirable (10 min, AUTH_SECRET): la app muestra la imagen sin sesión en
// Atarama Account, pero el enlace muere solo y nadie puede fabricarlo.
// Sin firma válida o caducada → 404 (mismo por foto ausente: sin pistas).
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { guardApi } from '@/lib/auth/guard';
import { validPhotoSignature } from '@/lib/oidc/flow';

const LIMIT_READ = 120; // los <img> de las apps piden esto por cada avatar
const WINDOW_MS = 60 * 1000;

export async function GET(
  request: NextRequest,
  { params }: { params: Promise<{ userId: string }> },
) {
  const blocked = await guardApi(request, 'oidc-photo', LIMIT_READ, WINDOW_MS);
  if (blocked) return blocked;

  const { userId } = await params;
  const search = new URL(request.url).searchParams;
  if (!validPhotoSignature(userId, search.get('exp'), search.get('sig'))) {
    return new NextResponse(null, { status: 404 });
  }

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { photo: true, photoType: true },
  });
  if (!user?.photo || !user.photoType) {
    return new NextResponse(null, { status: 404 }); // sin foto: la app usa su fallback
  }

  return new NextResponse(new Uint8Array(user.photo), {
    headers: {
      'Content-Type': user.photoType,
      // El MIME lo dedujo magic bytes al subir, pero el header cuesta nada y
      // cierra la puerta al sniffing en clientes raros (igual que profile/photo).
      'X-Content-Type-Options': 'nosniff',
      'Cache-Control': 'private, max-age=300',
    },
  });
}
