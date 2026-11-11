// Atarama Account — pestaña "Seguridad": tarjeta compacta de acciones.
// El formulario de contraseña vive en un modal (change-password-modal.tsx)
// para que la página no se llene de campos; aquí solo se abren puertas.
'use client';

import { useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ChangePasswordModal } from './change-password-modal';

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
              Cámbiala cuando quieras: la escribes tú o la genera Atarama, con las
              mismas reglas y el mismo medidor que en el registro.
            </p>
          </div>
          <Button onClick={() => setModalOpen(true)}>
            <KeyRound className="size-4" aria-hidden />
            Cambiar contraseña
          </Button>
        </div>
      </div>

      <ChangePasswordModal username={username} open={modalOpen} onOpenChange={setModalOpen} />
    </div>
  );
}
