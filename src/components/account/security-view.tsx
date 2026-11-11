// Atarama Account — pestaña "Seguridad": tarjeta de contraseña (abre el modal),
// sesiones activas e historial de actividad. Formularios pesados en modal;
// listas en grid para que la página respire.
'use client';

import { useState } from 'react';
import { KeyRound, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ChangePasswordModal } from './change-password-modal';
import { TwoFactorCard } from './two-factor-card';
import { SessionsCard } from './sessions-card';
import { ActivityCard } from './activity-card';

interface SecurityViewProps {
  username: string;
}

export function SecurityView({ username }: SecurityViewProps) {
  const [modalOpen, setModalOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Seguridad</h1>
        <p className="text-sm text-muted-foreground">
          Protege el acceso a tu cuenta de Atarama.
        </p>
      </div>

      {/* Contraseña: abrir el modal de cambio */}
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-emerald-100">
            <KeyRound className="size-5 text-emerald-700" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Contraseña</h2>
            <p className="text-sm text-muted-foreground">
              Cámbiala cuando quieras: la escribes tú o la genera Atarama. Al
              guardar, cerramos las sesiones de los demás dispositivos.
            </p>
          </div>
          <Button onClick={() => setModalOpen(true)}>
            <KeyRound className="size-4" aria-hidden />
            Cambiar contraseña
          </Button>
        </div>
      </div>

      <TwoFactorCard />
      <SessionsCard />
      <ActivityCard />

      <ChangePasswordModal username={username} open={modalOpen} onOpenChange={setModalOpen} />
    </div>
  );
}
