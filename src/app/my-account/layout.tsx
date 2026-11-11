// Atarama Account — layout del panel /my-account: guarda la sesión y monta el shell
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { AccountShell } from '@/components/account/account-shell';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function MyAccountLayout({ children }: { children: React.ReactNode }) {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { username: true, role: true }, // nunca exponemos el hash
  });

  return (
    <AccountShell username={user?.username ?? null} role={user?.role ?? null}>
      {children}
    </AccountShell>
  );
}
