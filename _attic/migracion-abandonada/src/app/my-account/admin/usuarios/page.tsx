// Atarama Account — /my-account/admin/usuarios: listado completo de cuentas
// (sección Admin). Solo el staff: si el rol no lo es, al panel sin drama.
import { redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { isAdminRole } from '@/lib/auth/roles';
import { AdminUsersView } from '@/components/admin/users-view';

export const dynamic = 'force-dynamic'; // sesión y rol siempre frescos (CSP/nonce)

export default async function AdminUsersPage() {
  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (!user || !isAdminRole(user.role)) redirect('/my-account');

  return <AdminUsersView />;
}
