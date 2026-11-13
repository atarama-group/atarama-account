// Atarama Account — /panel/user/:opcion — secciones de la cuenta propia:
// seguridad, historial y aplicaciones conectadas. Cualquier otra "opcion" es
// un 404 limpio, no un renderizado vacío. El servidor vuelve a comprobar la
// sesión aquí.
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { SecurityView } from '@/components/account/security-view';
import { HistoryView } from '@/components/account/history-view';
import { ConnectedAppsView } from '@/components/account/connected-apps-view';

export const dynamic = 'force-dynamic'; // sesión siempre fresca (CSP/nonce)

const SECTIONS = ['seguridad', 'historial', 'aplicaciones'] as const;
type Section = (typeof SECTIONS)[number];

export default async function UserSectionPage({
  params,
}: {
  params: Promise<{ opcion: string }>;
}) {
  const { opcion } = await params;
  if (!SECTIONS.includes(opcion as Section)) notFound();

  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  if (opcion === 'historial') return <HistoryView />;
  if (opcion === 'aplicaciones') return <ConnectedAppsView />;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { username: true }, // el username alimenta la regla "no contenerlo"
  });
  if (!user) redirect('/');

  return <SecurityView username={user.username} />;
}
