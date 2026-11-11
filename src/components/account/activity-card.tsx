// Atarama Account — tarjeta "Historial de actividad" (compacta): SIN listado.
// El contenido solo se muestra al pulsar el botón, en el modal de actividad;
// desde el modal se llega a la pestaña Historial cuando hay más de 10 eventos.
'use client';

import { useState } from 'react';
import { History } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ActivityModal } from './activity-modal';

export function ActivityCard() {
  const [open, setOpen] = useState(false);

  return (
    <>
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex flex-wrap items-center gap-4">
          <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-violet-100">
            <History className="size-5 text-violet-700" aria-hidden />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="font-semibold">Historial de actividad</h2>
            <p className="text-sm text-muted-foreground">
              Cada acceso y cada cambio de tu cuenta queda registrado. Se conserva 90 días.
            </p>
          </div>
        </div>

        <div className="mt-4">
          <Button onClick={() => setOpen(true)}>Ver actividad</Button>
        </div>
      </div>

      <ActivityModal open={open} onOpenChange={setOpen} />
    </>
  );
}
