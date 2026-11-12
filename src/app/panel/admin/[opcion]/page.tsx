// Atarama Account — /panel/admin/:opcion — secciones del staff ("usuarios" y
// "email"). Solo roles staff llegan a renderizar: si el rol fresco de la BD no
// lo es, al panel sin drama (la barra lateral no es autoridad). Email es
// configuración de infraestructura: solo owner/admin (canManageConfig).
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { canManageConfig, isAdminRole } from '@/lib/auth/roles';
import { AdminUsersView } from '@/components/admin/users-view';
import { AdminEmailView } from '@/components/admin/email-view';

export const dynamic = 'force-dynamic'; // sesión y rol siempre frescos (CSP/nonce)

const SECTIONS = ['usuarios', 'email'] as const;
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
    select: { id: true, role: true },
  });
  if (!user || !isAdminRole(user.role)) redirect('/panel');
  if (opcion === 'email' && !canManageConfig(user.role)) redirect('/panel');

  // El id y el rol frescos del actor alimentan los límites de la UI (un admin
  // jamás ve el rol owner/admin como asignable; nadie edita su propio rol).
  if (opcion === 'email') return <AdminEmailView />;
  return <AdminUsersView actorId={user.id} actorRole={user.role} />;
}
