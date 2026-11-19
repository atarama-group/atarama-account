// Atarama Account — estructura del panel: cabecera + barra lateral + contenido.
// Todas las pestañas de la barra navegan de verdad: no hay entradas "pronto".
'use client';

import { useState } from 'react';
import Link, { useLinkStatus } from 'next/link';
import { usePathname } from 'next/navigation';
import {
  AppWindow,
  Coins,
  Headset,
  History,
  LifeBuoy,
  Loader2,
  LogOut,
  Mail,
  CreditCard,
  PlugZap,
  FileClock,
  ReceiptText,
  ScrollText,
  ShieldCheck,
  TriangleAlert,
  UserRound,
  Users,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';
import { canManageApps, canManageConfig, isAdminRole } from '@/lib/auth/roles';

interface AccountShellProps {
  username: string | null;
  role: string | null;
  children: React.ReactNode;
}

// Pestañas activas: rutas reales del panel. El grupo de usuario vive bajo
// /panel/user/:opcion y la principal es /panel.
const NAV_ACTIVE: { href: string; label: string; icon: LucideIcon; danger?: boolean }[] = [
  { href: '/panel', label: 'Perfil', icon: UserRound },
  { href: '/panel/user/seguridad', label: 'Seguridad', icon: ShieldCheck },
  { href: '/panel/user/aplicaciones', label: 'Conectadas', icon: PlugZap },
  { href: '/panel/user/historial', label: 'Historial', icon: History },
  { href: '/panel/user/creditos', label: 'Mis créditos', icon: Coins },
  { href: '/panel/user/soporte', label: 'Soporte', icon: LifeBuoy },
  { href: '/panel/user/zona-de-peligro', label: 'Zona de peligro', icon: TriangleAlert, danger: true },
];

// Sección Admin, separada en la barra lateral: solo la ve el staff (los que
// no son cuentas "user"). Las páginas validan el rol de nuevo en el servidor.
// `config: true` marca la configuración de infraestructura (Email, Pagos):
// solo la ven owner/admin — el soporte no la tiene en la barra (roles.ts decide).
// `owner: true` marca Aplicaciones: registrar apps hermanas (OIDC + clave de
// email + clave de cobro) y tocar credenciales es EXCLUSIVO del owner.
const NAV_ADMIN: { href: string; label: string; icon: LucideIcon; config?: boolean; owner?: boolean }[] = [
  { href: '/panel/admin/usuarios', label: 'Usuarios', icon: Users },
  { href: '/panel/admin/soporte', label: 'Soporte', icon: Headset },
  { href: '/panel/admin/reclamaciones', label: 'Reclamaciones', icon: ScrollText },
  { href: '/panel/admin/auditoria', label: 'Auditoría', icon: FileClock },
  { href: '/panel/admin/depositos', label: 'Depósitos', icon: ReceiptText, config: true },
  { href: '/panel/admin/email', label: 'Email', icon: Mail, config: true },
  { href: '/panel/admin/pagos', label: 'Pagos', icon: CreditCard, config: true },
  { href: '/panel/admin/aplicaciones', label: 'Aplicaciones', icon: AppWindow, owner: true },
];

export function AccountShell({ username, role, children }: AccountShellProps) {
  const pathname = usePathname();
  const { toast } = useToast();
  const [saliendo, setSaliendo] = useState(false);

  const logout = async () => {
    if (saliendo) return; // un clic basta: mientras sale, el botón está ocupado
    setSaliendo(true);
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      if (!res.ok) throw new Error('logout');
      // Navegación COMPLETA (misma garantía que el login): la recarga re-evalúa
      // la sesión en el servidor y el proxy decide qué mostrar. saliendo queda
      // true a propósito: no hay parpadeo de vuelta a «Salir».
      // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberado: recarga completa como garantía
      window.location.assign('/');
    } catch {
      // Fallo de red o del servidor: la sesión SIGUE viva — navegar a "/"
      // devolvería al panel (proxy: sesión válida en / → /panel). Avisar y
      // quedarse, con el botón otra vez disponible para reintentar.
      toast({
        title: 'No pudimos cerrar la sesión',
        description: 'Revisa tu conexión e inténtalo otra vez.',
        variant: 'destructive',
      });
      setSaliendo(false);
    }
  };

  // Submit del form nativo CON JS hidratado: interceptamos y usamos el camino
  // de feedback (spinner + toasts). SIN JS el preventDefault nunca se registra
  // y el POST nativo viaja entero: la ruta responde 303 → "/" y el usuario
  // sale igual. Un clic nunca se pierde en silencio.
  const salirConFeedback = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    void logout();
  };

  // La firma del JWT era válida pero el usuario ya no existe en la BD:
  // ofrecemos limpiar la cookie para romper cualquier estado inconsistente.
  if (!username) {
    return (
      <div className="flex min-h-screen flex-col items-center justify-center gap-4 px-4 text-center">
        <ShieldCheck className="size-10 text-amber-600" aria-hidden />
        <h1 className="text-2xl font-bold">Tu sesión ya no es válida</h1>
        <p className="text-muted-foreground">Parece que esta cuenta ya no existe.</p>
        <Button onClick={logout}>Cerrar sesión y volver</Button>
      </div>
    );
  }

// Enlace de la barra lateral con FEEDBACK INMEDIATO: mientras el servidor
// renderiza la sección destino, el icono se vuelve un spinner (useLinkStatus
// de next/link). Antes el clic «no hacía nada» hasta que llegaba la página —
// la gente picaba dos veces (hallazgo v5.5 de la auditoría de usabilidad).
function SidebarLink({
  href,
  label,
  Icon,
  active,
  danger,
}: {
  href: string;
  label: string;
  Icon: LucideIcon;
  active: boolean;
  danger?: boolean;
}) {
  return (
    <Link
      href={href}
      aria-current={active ? 'page' : undefined}
      className={`flex items-center gap-2.5 rounded-lg px-3 py-2 text-sm font-medium transition-colors ${
        active
          ? 'bg-primary text-primary-foreground'
          : danger
            ? 'text-destructive/80 hover:bg-destructive/10 hover:text-destructive'
            : 'text-muted-foreground hover:bg-muted hover:text-foreground'
      }`}
    >
      <PendingIcon Icon={Icon} />
      {label}
    </Link>
  );
}

// Hijo del <Link>: useLinkStatus solo funciona dentro de un enlace. Devuelve
// el spinner si la navegación de ESTE enlace sigue en curso.
function PendingIcon({ Icon }: { Icon: LucideIcon }) {
  const { pending } = useLinkStatus();
  if (!pending) return <Icon className="size-4 shrink-0" aria-hidden />;
  return <Loader2 className="size-4 shrink-0 animate-spin" aria-hidden />;
}

  return (
    <div className="flex min-h-screen flex-col">
      <header className="border-b bg-background/95 backdrop-blur">
        <div className="flex h-16 w-full items-center justify-between px-4 sm:px-6 lg:px-8">
          <Link href="/panel" className="flex items-center gap-2">
            <ShieldCheck className="size-6 text-emerald-600" aria-hidden />
            <span className="text-lg font-bold tracking-tight">
              Atarama <span className="text-muted-foreground font-medium">Account</span>
            </span>
          </Link>
          <form
            action="/api/auth/logout"
            method="post"
            onSubmit={salirConFeedback}
            className="contents" // el form no rompe el flex del header
          >
            <Button type="submit" variant="outline" size="sm" disabled={saliendo}>
              {saliendo ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <LogOut className="size-4" aria-hidden />
              )}
              {saliendo ? 'Saliendo…' : 'Salir'}
            </Button>
          </form>
        </div>
      </header>

      <div className="flex w-full flex-1 flex-col gap-6 px-4 py-6 sm:px-6 md:flex-row md:py-8 lg:px-8">
        {/* Barra lateral: vertical en escritorio, fila de pestañas en móvil */}
        <nav
          aria-label="Secciones de la cuenta"
          className="flex gap-1.5 overflow-x-auto md:w-60 md:shrink-0 md:flex-col md:gap-1 md:self-start md:sticky md:top-24"
        >
          {NAV_ACTIVE.map(({ href, label, icon, danger }) => (
            <SidebarLink
              key={href}
              href={href}
              label={label}
              Icon={icon}
              active={pathname === href}
              danger={danger}
            />
          ))}

          {/* Grupo Admin, separado: solo existe si el rol no es "user" */}
          {isAdminRole(role) && (
            <>
              <div className="hidden px-3 pb-1 pt-4 text-xs font-semibold uppercase tracking-wide text-muted-foreground/60 md:block">
                Admin
              </div>
              {NAV_ADMIN.filter(
                (item) =>
                  (!item.config || canManageConfig(role)) &&
                  (!item.owner || canManageApps(role)),
              ).map(({ href, label, icon }) => (
                <SidebarLink
                  key={href}
                  href={href}
                  label={label}
                  Icon={icon}
                  active={pathname === href}
                />
              ))}
            </>
          )}
        </nav>

        <main className="min-w-0 flex-1">{children}</main>
      </div>

      <footer className="mt-auto border-t px-4 py-5 text-center text-sm text-muted-foreground sm:px-6 lg:px-8">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5">
          <Link href="/privacidad" className="underline-offset-2 hover:text-foreground hover:underline">
            Privacidad
          </Link>
          <Link href="/legal" className="underline-offset-2 hover:text-foreground hover:underline">
            Términos y aviso legal
          </Link>
          <Link href="/cookies" className="underline-offset-2 hover:text-foreground hover:underline">
            Cookies
          </Link>
          <Link href="/reclamaciones" className="underline-offset-2 hover:text-foreground hover:underline">
            Libro de reclamaciones
          </Link>
          <span>© {new Date().getFullYear()} Atarama Group — Atarama Account</span>
        </div>
      </footer>
    </div>
  );
}
