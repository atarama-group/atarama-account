// Atarama Account — pestaña "Historial" de /my-account (el shell va en layout.tsx)
import { redirect } from 'next/navigation';
import { getSessionUserId } from '@/lib/auth/session';
import { HistoryView } from '@/components/account/history-view';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function HistoryPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al proxy

  return <HistoryView />;
}
