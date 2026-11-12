// Atarama Account — tile "Historial de actividad" (compacto, sin contenido):
// igual que las demás tarjetas, el click abre el modal de actividad; nada se
// muestra en la página hasta entonces.
'use client';

import { useState } from 'react';
import { History } from 'lucide-react';
import { ActionTile } from './action-tile';
import { ActivityModal } from './activity-modal';

export function ActivityCard() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <ActionTile
        onClick={() => setOpen(true)}
        icon={<History className="size-5 text-violet-700" aria-hidden />}
        iconClass="bg-violet-100"
        title="Historial de actividad"
        description="Cada acceso y cada cambio de tu cuenta queda registrado. Se conserva 90 días."
      />

      <ActivityModal open={open} onOpenChange={setOpen} />
    </>
  );
}
