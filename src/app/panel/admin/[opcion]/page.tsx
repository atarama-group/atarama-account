// Atarama Account — /panel/admin/:opcion — secciones del staff (de momento,
// "usuarios"). Solo roles staff llegan a renderizar: si el rol fresco de la BD
// no lo es, al panel sin drama (la barra lateral no es autoridad).
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { isAdminRole } from '@/lib/auth/roles';
import { AdminUsersView } from '@/components/admin/users-view';

export const dynamic = 'force-dynamic'; // sesión y rol siempre frescos (CSP/nonce)

const SECTIONS = ['usuarios'] as const;
type Section = (typeof SECTIONS)[number];

export default async function AdminSectionPage({
  params,
}: {
  params: Promise<{ opcion: string }>;
}) {
  const { opcion } = await params;
  if (!SECTIONS.includes(opcion as Section)) notFound();

  const userId = await getSessionUserId();
  if (!userId) redirect('/'); // doble comprobación junto al middleware

  const user = await db.user.findUnique({
    where: { id: userId },
    select: { role: true },
  });
  if (!user || !isAdminRole(user.role)) redirect('/panel');

  return <AdminUsersView />;
}
