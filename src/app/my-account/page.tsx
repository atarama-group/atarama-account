// Atarama Account — página /my-account (solo accesible con sesión válida)
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { AccountView } from '@/components/account/account-view';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function MyAccountPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { username: true, role: true, createdAt: true }, // nunca exponemos el hash
  });

  return (
    <div className="flex min-h-screen flex-col">
      <AccountView
        username={user?.username ?? null}
        role={user?.role ?? null}
        memberSince={user?.createdAt ?? null}
      />
    </div>
  );
}
