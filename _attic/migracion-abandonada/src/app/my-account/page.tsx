// Atarama Account — pestaña "Resumen" de /my-account (el shell va en layout.tsx)
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { SummaryView } from '@/components/account/summary-view';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function MyAccountPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { username: true, role: true, createdAt: true }, // nunca exponemos el hash
  });
  if (!user) redirect('/'); // la sesión apunta a una cuenta borrada: el shell lo maneja

  return <SummaryView username={user.username} role={user.role} memberSince={user.createdAt} />;
}
