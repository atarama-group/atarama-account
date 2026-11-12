// Atarama Account — pestaña "Resumen" del panel: datos de la cuenta y atajos
'use client';

import Link from 'next/link';
import { KeyRound, Sparkles, UserRound } from 'lucide-react';
import { RoleBadge } from './role-badge';

interface SummaryViewProps {
  username: string;
  role: string | null;
  memberSince: Date | null;
}

export function SummaryView({ username, role, memberSince }: SummaryViewProps) {
  const memberSinceText = memberSince
    ? memberSince.toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Resumen</h1>
        <p className="text-sm text-muted-foreground">Los datos de tu cuenta, de un vistazo.</p>
      </div>

      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-3">
          <div className="flex size-12 shrink-0 items-center justify-center rounded-full bg-emerald-100">
            <UserRound className="size-6 text-emerald-700" aria-hidden />
          </div>
          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <h2 className="truncate text-xl font-bold">Hola, {username}</h2>
              {role && <RoleBadge role={role} />}
            </div>
            {memberSinceText && (
              <p className="text-sm text-muted-foreground">Miembro desde el {memberSinceText}</p>
            )}
          </div>
        </div>

        <div className="mt-5 space-y-2 rounded-lg bg-muted/50 p-4 text-sm text-muted-foreground">
          <p>
            <strong className="text-foreground">Tu contraseña la creaste tú o el sistema:</strong> si
            la pierdes, la redefiniremos desde el equipo.
          </p>
          <p>Aquí irán llegando más funciones de tu cuenta Atarama.</p>
        </div>
      </div>

      {/* Atajos rápidos */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/panel/user/seguridad"
          className="group rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-emerald-300 hover:bg-emerald-50/50"
        >
          <div className="flex items-center gap-3">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100">
              <KeyRound className="size-5 text-emerald-700" aria-hidden />
            </div>
            <div>
              <p className="text-sm font-semibold">Cambiar contraseña</p>
              <p className="text-xs text-muted-foreground">En Seguridad, con reglas y medidor.</p>
            </div>
          </div>
        </Link>

        <div className="rounded-xl border border-dashed bg-card/50 p-4" aria-disabled>
          <div className="flex items-center gap-3 opacity-60">
            <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-muted">
              <Sparkles className="size-5 text-muted-foreground" aria-hidden />
            </div>
            <div>
              <p className="text-sm font-semibold">Más funciones</p>
              <p className="text-xs text-muted-foreground">Sesiones, avisos y más: muy pronto.</p>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
