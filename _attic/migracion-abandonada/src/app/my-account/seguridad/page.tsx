// Atarama Account — pestaña "Seguridad" de /my-account (el shell va en layout.tsx)
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { SecurityView } from '@/components/account/security-view';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function SecurityPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { username: true }, // el username alimenta la regla "no contenerlo"
  });
  if (!user) redirect('/');

  return <SecurityView username={user.username} />;
}
