// Atarama Account — /panel/user/:opcion — secciones de la cuenta propia:
// seguridad, historial, aplicaciones conectadas, créditos y soporte.
// Cualquier otra "opcion" es un 404 limpio, no un renderizado vacío. El
// servidor vuelve a comprobar la sesión aquí.
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { SecurityView } from '@/components/account/security-view';
import { HistoryView } from '@/components/account/history-view';
import { ConnectedAppsView } from '@/components/account/connected-apps-view';
import { CreditsView } from '@/components/account/credits-view';
import { SupportView } from '@/components/account/support-view';
import { DangerZoneView } from '@/components/account/danger-zone-view';

export const dynamic = 'force-dynamic'; // sesión siempre fresca (CSP/nonce)

const SECTIONS = ['seguridad', 'historial', 'aplicaciones', 'creditos', 'soporte', 'zona-de-peligro'] as const;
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
  if (opcion === 'creditos') return <CreditsView />;
  if (opcion === 'soporte') return <SupportView />;

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { username: true }, // el username alimenta la regla "no contenerlo"
  });
  if (!user) redirect('/');

  if (opcion === 'zona-de-peligro') return <DangerZoneView username={user.username} />;
  return <SecurityView username={user.username} />;
}
