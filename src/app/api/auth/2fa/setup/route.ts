// POST /api/auth/2fa/setup — genera el secreto TOTP y devuelve la URI otpauth://
// para pintar el QR. El secreto queda guardado pero INACTIVO: la activación
// real exige confirmar un código válido (enable). Llamar de nuevo regenera el
// secreto (si el usuario abandona el alta no queda nada activo).
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { getSession } from '@/lib/auth/session';
import { generateTotpSecret, totpUri } from '@/lib/auth/totp';
import { sealSecret } from '@/lib/auth/secret-box';
import { guardApi, jsonError } from '@/lib/auth/guard';

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, '2fa-setup', 10, 10 * 60 * 1000);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Necesitas una sesión activa.');

  const user = await db.user.findUnique({
    where: { id: session.userId },
    select: { username: true, twoFactorEnabled: true },
  });
  if (!user) return jsonError(401, 'Necesitas una sesión activa.');
  if (user.twoFactorEnabled) return jsonError(400, 'La verificación en dos pasos ya está activada.');

  const secret = generateTotpSecret();
  // Cifrado en reposo (secret-box.ts): un dump de la BD no basta para saltar
  // el 2FA. El secreto en claro solo viaja UNA vez al dueño de la sesión.
  await db.user.update({
    where: { id: session.userId },
    data: { twoFactorSecret: sealSecret(secret) },
  });

  return NextResponse.json({
    otpauthUri: totpUri(secret, user.username),
    // El secreto en claro viaja una vez, al dueño de la sesión ya autenticada,
    // por si prefiere escribirlo a mano en la app en vez de escanear el QR.
    secret,
  });
}
