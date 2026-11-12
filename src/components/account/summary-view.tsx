// Atarama Account — pestaña "Perfil" del panel, organizada en GRIDS:
//   fila 1 (lg:grid-cols-2)  → tarjeta de identidad (avatar + datos visibles)
//                              y tarjeta de datos editables (correo)
// Seguridad e Historial tienen su propia sección en la barra lateral: aquí no
// se duplican atajos. La foto de perfil se edita en el modal (photo-modal.tsx);
// nada de contenido pesado vive en la página.
'use client';

import { useState } from 'react';
import { Camera } from 'lucide-react';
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
  hasPhoto: boolean;
  photoVersion: string | null;
}

export function SummaryView({
  username,
  role,
  memberSince,
  email,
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
        <h1 className="text-2xl font-bold tracking-tight">Perfil</h1>
        <p className="text-sm text-muted-foreground">Cómo se ve tu cuenta en Atarama.</p>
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
              <p className="mt-0.5 truncate text-sm text-muted-foreground">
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

        {/* Tarjeta de datos editables (correo) */}
        <ProfileDataCard email={email} onSaved={refresh} />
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
