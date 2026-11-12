// Atarama Account — /panel: página principal del panel (pestaña "Resumen").
// El shell (cabecera + barra lateral + protección de sesión) vive en layout.tsx.
// Carga los datos visibles del perfil (correo, cargo, foto) SIN traer los
// bytes: el <img> los pide a /api/profile/photo por su cuenta.
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { SummaryView } from '@/components/account/summary-view';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function PanelPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      username: true,
      role: true,
      createdAt: true,
      email: true,
      cargo: true,
      photoType: true, // basta para saber si hay foto (sin traer los bytes)
      photoUpdatedAt: true, // versión para invalidar la caché del <img>
    },
  });
  if (!user) redirect('/'); // la sesión apunta a una cuenta borrada: el shell lo maneja

  return (
    <SummaryView
      username={user.username}
      role={user.role}
      memberSince={user.createdAt}
      email={user.email}
      cargo={user.cargo}
      hasPhoto={Boolean(user.photoType)}
      photoVersion={user.photoUpdatedAt ? user.photoUpdatedAt.toISOString() : null}
    />
  );
}
