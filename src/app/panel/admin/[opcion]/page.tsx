// Atarama Account — /panel/admin/:opcion — secciones del staff: "usuarios",
// "soporte", "reclamaciones", "depositos", "email", "pagos", "aplicaciones" y
// "auditoria". Solo roles staff llegan a renderizar: si el rol fresco de la BD
// no lo es, al panel sin drama (la barra lateral no es autoridad). Depósitos,
// Email y Pagos son revisión/config de infraestructura (owner/admin) y
// Aplicaciones es SOLO DEL OWNER: ahí se registran las apps hermanas (OIDC +
// clave de email + clave de cobro) y se guardan las credenciales del grupo.
// Soporte y Reclamaciones son de TODOS los staff: atender al consumidor es el
// trabajo del rol support. Auditoría es de todos los staff también: ver qué
// hizo el staff no es un privilegio extra, es el control cruzado entre roles.
import { notFound, redirect } from 'next/navigation';
import { db } from '@/lib/db';
import { getSessionUserId } from '@/lib/auth/session';
import { canManageApps, canManageConfig, isAdminRole } from '@/lib/auth/roles';
import { AdminUsersView } from '@/components/admin/users-view';
import { AdminEmailView } from '@/components/admin/email-view';
import { AdminPaymentsView } from '@/components/admin/payments-view';
import { AdminAppsView } from '@/components/admin/apps-view';
import { AdminDepositsView } from '@/components/admin/deposits-view';
import { AdminSupportView } from '@/components/admin/support-view';
import { AdminReclamacionesView } from '@/components/admin/reclamaciones-view';
import { AdminAuditView } from '@/components/admin/audit-view';

export const dynamic = 'force-dynamic'; // sesión y rol siempre frescos (CSP/nonce)

const SECTIONS = ['usuarios', 'depositos', 'email', 'pagos', 'aplicaciones', 'soporte', 'reclamaciones', 'auditoria'] as const;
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
  if (opcion === 'depositos' && !canManageConfig(user.role)) redirect('/panel');
  if (opcion === 'email' && !canManageConfig(user.role)) redirect('/panel');
  if (opcion === 'pagos' && !canManageConfig(user.role)) redirect('/panel');
  if (opcion === 'aplicaciones' && !canManageApps(user.role)) redirect('/panel');

  // El id y el rol frescos del actor alimentan los límites de la UI (un admin
  // jamás ve el rol owner/admin como asignable; nadie edita su propio rol).
  if (opcion === 'aplicaciones') return <AdminAppsView />;
  if (opcion === 'depositos') {
    // La revisión de comprobantes externos es para owner Y admin.
    return <AdminDepositsView />;
  }
  if (opcion === 'email') {
    // Los admins CONSULTAN el email; guardar credenciales es solo del owner.
    return <AdminEmailView canEditConfig={canManageApps(user.role)} />;
  }
  if (opcion === 'pagos') {
    // Los admins CONSULTAN los pagos; guardar credenciales es solo del owner.
    return <AdminPaymentsView canEditConfig={canManageApps(user.role)} />;
  }
  if (opcion === 'soporte') {
    // La cola de soporte es de TODOS los staff (owner/admin/support): atender
    // usuarios es justo el trabajo del rol support.
    return <AdminSupportView />;
  }
  if (opcion === 'reclamaciones') {
    // El Libro de Reclamaciones también es de todos los staff: la ley pone el
    // libro a disposición del consumidor y el staff responde dentro del plazo.
    return <AdminReclamacionesView />;
  }
  if (opcion === 'auditoria') {
    // La auditoría de acciones de admin es de todos los staff: cualquier rol
    // del staff puede ver lo que CUALQUIER otro hizo — es el control cruzado.
    return <AdminAuditView />;
  }
  return <AdminUsersView actorId={user.id} actorRole={user.role} />;
}
