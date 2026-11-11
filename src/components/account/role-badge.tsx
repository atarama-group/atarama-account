// Atarama Account — badge de rol con color por rol (compartido en el panel)
import { Badge } from '@/components/ui/badge';
import { ROLE_LABELS, isRole } from '@/lib/auth/roles';

// owner ámbar, admin índigo, soporte celeste, user gris.
const ROLE_BADGE_STYLES: Record<string, string> = {
  owner: 'border-amber-300 bg-amber-100 text-amber-800',
  admin: 'border-indigo-300 bg-indigo-100 text-indigo-800',
  support: 'border-sky-300 bg-sky-100 text-sky-800',
};

export function RoleBadge({ role }: { role: string }) {
  return (
    <Badge variant="outline" className={ROLE_BADGE_STYLES[role] ?? 'text-muted-foreground'}>
      {isRole(role) ? ROLE_LABELS[role] : 'Usuario'}
    </Badge>
  );
}
