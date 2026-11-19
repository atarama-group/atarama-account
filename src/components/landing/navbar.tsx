// Atarama Account — barra superior: marca + acceso
'use client';

import { Loader2, LogOut, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

interface NavbarProps {
  username: string | null;
  loading: boolean;
  saliendo?: boolean; // true mientras el logout está en vuelo: spinner + botón ocupado
  onLoginClick: () => void;
  onLogout: () => void;
}

export function Navbar({ username, loading, saliendo, onLoginClick, onLogout }: NavbarProps) {
  return (
    <header className="border-b bg-background/95 backdrop-blur">
      <div className="flex h-16 w-full items-center justify-between px-4 sm:px-6 lg:px-8">
        <div className="flex items-center gap-2">
          <ShieldCheck className="size-6 text-emerald-600" aria-hidden />
          <span className="text-lg font-bold tracking-tight">
            Atarama <span className="text-muted-foreground font-medium">Account</span>
          </span>
        </div>

        {loading ? (
          <Skeleton className="h-9 w-28 rounded-md" />
        ) : username ? (
          <div className="flex items-center gap-2">
            <span className="hidden text-sm text-muted-foreground sm:inline">
              Hola, <strong className="text-foreground">{username}</strong>
            </span>
            <form
              action="/api/auth/logout"
              method="post"
              onSubmit={(event) => {
                // Con JS hidratado: interceptamos para el camino con toasts.
                // SIN JS el POST nativo viaja entero y el 303 recarga aquí.
                event.preventDefault();
                onLogout();
              }}
              className="contents"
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
        ) : (
          <Button size="sm" onClick={onLoginClick}>
            Entrar
          </Button>
        )}
      </div>
    </header>
  );
}
