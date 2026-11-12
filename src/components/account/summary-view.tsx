// Atarama Account — pestaña "Resumen" del panel, organizada en GRIDS:
//   fila 1 (lg:grid-cols-2)  → tarjeta de identidad (avatar + datos visibles)
//                              y tarjeta de datos editables (correo + cargo)
//   fila 2 (sm:grid-cols-2)  → atajos a Seguridad e Historial
// La foto de perfil se edita en el modal (photo-modal.tsx); nada de contenido
// pesado vive en la página.
'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Camera, ChevronRight, History, KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Avatar } from './avatar';
import { RoleBadge } from './role-badge';
import { ProfileDataCard } from './profile-data-card';
import { PhotoModal } from './photo-modal';
import { useRouter } from 'next/navigation';

interface SummaryViewProps {
  username: string;
  role: string | null;
  memberSince: Date | null;
  email: string | null;
  cargo: string | null;
  hasPhoto: boolean;
  photoVersion: string | null;
}

export function SummaryView({
  username,
  role,
  memberSince,
  email,
  cargo,
  hasPhoto,
  photoVersion,
}: SummaryViewProps) {
  const [photoOpen, setPhotoOpen] = useState(false);
  const router = useRouter();

  const memberSinceText = memberSince
    ? memberSince.toLocaleDateString('es-ES', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      })
    : null;

  const refresh = () => router.refresh();

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Resumen</h1>
        <p className="text-sm text-muted-foreground">Tu perfil y tus atajos, de un vistazo.</p>
      </div>

      {/* Fila 1: identidad + datos editables, misma altura por columna */}
      <div className="grid gap-3 lg:grid-cols-2">
        {/* Tarjeta de identidad */}
        <div className="flex flex-col rounded-xl border bg-card p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <Avatar username={username} hasPhoto={hasPhoto} photoVersion={photoVersion} size="lg" />
            <div className="min-w-0 flex-1">
              <div className="flex flex-wrap items-center gap-2">
                <h2 className="truncate text-xl font-bold">{username}</h2>
                {role && <RoleBadge role={role} />}
              </div>
              <p className="mt-0.5 text-sm font-medium">
                {cargo ?? <span className="font-normal text-muted-foreground">Sin cargo definido</span>}
              </p>
              <p className="truncate text-sm text-muted-foreground">
                {email ?? 'Sin correo'}
              </p>
              {memberSinceText && (
                <p className="mt-1 text-sm text-muted-foreground">
                  Miembro desde el {memberSinceText}
                </p>
              )}
            </div>
          </div>

          <Button
            variant="outline"
            className="mt-auto w-full"
            onClick={() => setPhotoOpen(true)}
          >
            <Camera className="size-4" aria-hidden />
            Editar foto
          </Button>
        </div>

        {/* Tarjeta de datos editables (correo + cargo) */}
        <ProfileDataCard email={email} cargo={cargo} onSaved={refresh} />
      </div>

      {/* Fila 2: atajos rápidos, misma altura por columna */}
      <div className="grid gap-3 sm:grid-cols-2">
        <Link
          href="/panel/user/seguridad"
          className="group flex h-full items-center gap-3 rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-emerald-300 hover:bg-emerald-50/50"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100">
            <KeyRound className="size-5 text-emerald-700" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Seguridad</p>
            <p className="text-xs text-muted-foreground">
              Contraseña, sesiones, 2FA y actividad.
            </p>
          </div>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>

        <Link
          href="/panel/user/historial"
          className="group flex h-full items-center gap-3 rounded-xl border bg-card p-4 shadow-sm transition-colors hover:border-violet-300 hover:bg-violet-50/50"
        >
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-violet-100">
            <History className="size-5 text-violet-700" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold">Historial</p>
            <p className="text-xs text-muted-foreground">
              Cada acceso y cada cambio de tu cuenta.
            </p>
          </div>
          <ChevronRight
            className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
            aria-hidden
          />
        </Link>
      </div>

      <PhotoModal
        username={username}
        hasPhoto={hasPhoto}
        photoVersion={photoVersion}
        open={photoOpen}
        onOpenChange={setPhotoOpen}
      />
    </div>
  );
}
