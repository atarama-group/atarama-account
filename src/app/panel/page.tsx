// Atarama Account — /panel: página principal del panel (pestaña "Perfil").
// El shell (cabecera + barra lateral + protección de sesión) vive en layout.tsx.
// Carga los datos visibles del perfil (correo, foto) SIN traer los bytes: el
// <img> los pide a /api/profile/photo por su cuenta.
import { redirect } from 'next/navigation';
import { getSessionUserId } from '@/lib/auth/session';
import { getPanelUser } from '@/lib/auth/panel-user';
import { SummaryView } from '@/components/account/summary-view';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function PanelPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await getPanelUser(userId); // el layout ya pidió esto: cache() lo deduplica
  if (!user) redirect('/'); // la sesión apunta a una cuenta borrada: el shell lo maneja

  return (
    <SummaryView
      username={user.username}
      memberSince={user.createdAt}
      email={user.email}
      hasPhoto={Boolean(user.photoType)}
      photoVersion={user.photoUpdatedAt ? user.photoUpdatedAt.toISOString() : null}
    />
  );
}
