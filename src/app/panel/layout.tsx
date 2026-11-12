// Atarama Account — layout del panel /panel: guarda la sesión y monta el shell.
// Es el único lugar que decide "hay carcasa de panel": todas las secciones
// (/panel/user/*, /panel/admin/*) cuelgan de aquí y heredan la protección.
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { AccountShell } from '@/components/account/account-shell';

export const dynamic = 'force-dynamic'; // siempre evalúa la sesión en el servidor

export default async function PanelLayout({ children }: { children: React.ReactNode }) {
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
