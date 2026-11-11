// Atarama Account — vista de la cuenta del usuario (cliente)
'use client';

import { useRouter } from 'next/navigation';
import { LogOut, ShieldCheck, UserRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { ROLE_LABELS, isRole } from '@/lib/auth/roles';

// Color del badge según el rol (owner ámbar, admin índigo, soporte celeste).
const ROLE_BADGE_STYLES: Record<string, string> = {
  owner: 'border-amber-300 bg-amber-100 text-amber-800',
  admin: 'border-indigo-300 bg-indigo-100 text-indigo-800',
  support: 'border-sky-300 bg-sky-100 text-sky-800',
};

interface AccountViewProps {
  username: string | null;
  role: string | null;
  memberSince: Date | null;
}

export function AccountView({ username, role, memberSince }: AccountViewProps) {
  const router = useRouter();

  const logout = async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    router.replace('/'); // el middleware deja volver si ya no hay sesión
  };

  // La firma del JWT era válida pero el usuario ya no existe en la BD:
  // ofrecemos limpiar la cookie para romper cualquier estado inconsistente.
  if (!username) {
    return (
      <div className="flex flex-1 flex-col items-center justify-center gap-4 px-4 text-center">
        <ShieldCheck className="size-10 text-amber-600" aria-hidden />
        <h1 className="text-2xl font-bold">Tu sesión ya no es válida</h1>
        <p className="text-muted-foreground">Parece que esta cuenta ya no existe.</p>
        <Button onClick={logout}>Cerrar sesión y volver</Button>
      </div>
    );
  }

  return (
    <>
      <header className="border-b bg-background/95 backdrop-blur">
        <div className="mx-auto flex h-16 max-w-5xl items-center justify-between px-4">
          <div className="flex items-center gap-2">
            <ShieldCheck className="size-6 text-emerald-600" aria-hidden />
            <span className="text-lg font-bold tracking-tight">
              Atarama <span className="text-muted-foreground font-medium">Account</span>
            </span>
          </div>
          <Button variant="outline" size="sm" onClick={logout}>
            <LogOut className="size-4" aria-hidden />
            Salir
          </Button>
        </div>
      </header>

      <main className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 py-16">
        <div className="w-full max-w-md rounded-xl border bg-card p-6 shadow-sm">
          <div className="flex items-center gap-3">
            <div className="flex size-12 items-center justify-center rounded-full bg-emerald-100">
              <UserRound className="size-6 text-emerald-700" aria-hidden />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold">Hola, {username}</h1>
                {role && (
                  <Badge
                    variant="outline"
                    className={ROLE_BADGE_STYLES[role] ?? 'text-muted-foreground'}
                  >
                    {isRole(role) ? ROLE_LABELS[role] : 'Usuario'}
                  </Badge>
                )}
              </div>
              <p className="text-sm text-muted-foreground">
                {memberSince &&
                  `Miembro desde el ${memberSince.toLocaleDateString('es-ES', {
                    day: 'numeric',
                    month: 'long',
                    year: 'numeric',
                  })}`}
              </p>
            </div>
          </div>

          <div className="mt-5 space-y-2 rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">
            <p>
              <strong className="text-foreground">Tu contraseña la creaste tú o el sistema:</strong>{' '}
              si la pierdes, la redefiniremos desde el equipo.
            </p>
            <p>Aquí irán llegando más funciones de tu cuenta Atarama.</p>
          </div>
        </div>
      </main>

      <footer className="mt-auto border-t py-6 text-center text-sm text-muted-foreground">
        © 2026 Atarama Group — Atarama Account
      </footer>
    </>
  );
}
