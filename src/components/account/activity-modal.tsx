// Atarama Account — modal "Actividad reciente": se abre desde el botón de la
// tarjeta Historial en Seguridad (el contenido NO vive en la página). Muestra
// la actividad paginada de 10 en 10 con borrado uno a uno; si hay más de 10
// eventos, enlaza a la pestaña Historial (tabla completa con borrado total y
// descarga de copia).
'use client';

import { useCallback, useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ChevronLeft, ChevronRight, History, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { StepUpField, useActorTwoFa } from './step-up-field';
import { useToast } from '@/hooks/use-toast';
import type { ActivityEvent } from './activity-meta';
import { ActivityRow } from './activity-row';

const PAGE_SIZE = 10;

interface ActivityModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function ActivityModal({ open, onOpenChange }: ActivityModalProps) {
  const router = useRouter();
  const { toast } = useToast();
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [code, setCode] = useState(''); // step-up (solo si el actor tiene 2FA)
  const twoFa = useActorTwoFa(open);

  const load = useCallback(async (target: number) => {
    setError(false);
    try {
      const res = await fetch(`/api/auth/activity?page=${target}&pageSize=${PAGE_SIZE}`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      // Tras borrar la última fila de una página, retrocedemos una si sobra.
      if (data.events.length === 0 && data.page > 1) {
        void load(data.page - 1);
        return;
      }
      setEvents(data.events);
      setTotal(data.total);
      setPage(data.page);
    } catch {
      setError(true);
    }
  }, []);

  // Cada apertura recarga desde la primera página: si entró algo nuevo
  // mientras tanto, se ve.
  useEffect(() => {
    if (open) {
      setEvents(null);
      setCode('');
      void load(1);
    }
  }, [open, load]);

  const deleteOne = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch('/api/auth/activity', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          id,
          ...(twoFa === true && code.trim() ? { code: code.trim() } : {}),
        }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        toast({
          title: 'No se pudo eliminar',
          description: data.error ?? 'Inténtalo de nuevo.',
          variant: 'destructive',
        });
        return;
      }
      toast({ title: 'Evento eliminado', description: 'Salió de tu historial.' });
      await load(page);
    } catch {
      toast({
        title: 'Error de conexión',
        description: 'El evento sigue en tu historial. Revisa tu red e inténtalo otra vez.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  const goFullHistory = () => {
    onOpenChange(false);
    router.push('/panel/user/historial');
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <History className="size-5 text-violet-700" aria-hidden />
            Actividad reciente
          </DialogTitle>
          <DialogDescription>
            Lo que pasa en tu cuenta, de 10 en 10. Con la papelera borras cualquier evento.
          </DialogDescription>
        </DialogHeader>

        <div className="grid max-h-[55vh] gap-1.5 overflow-y-auto pr-1">
          {events === null &&
            !error &&
            [0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}

          {error && events === null && (
            <div className="flex items-center justify-between rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No se pudo cargar la actividad.
              <Button variant="outline" size="sm" onClick={() => void load(page)}>
                <RefreshCw className="size-4" aria-hidden />
                Reintentar
              </Button>
            </div>
          )}

          {events?.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Todavía no hay actividad registrada.
            </p>
          )}

          {/* Step-up: borrar historia es anti-forense — con 2FA, código */}
          {twoFa === true && (
            <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3">
              <StepUpField
                id="stepup-activity"
                value={code}
                onChange={setCode}
                context="Para borrar eventos de tu historial"
              />
            </div>
          )}

          {events?.map((event) => (
            <ActivityRow
              key={event.id}
              event={event}
              deleting={busyId === event.id}
              disabled={busyId !== null}
              onDelete={(id) => void deleteOne(id)}
            />
          ))}
        </div>

        {total > PAGE_SIZE && (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3 border-t pt-3">
              <p className="text-sm text-muted-foreground">
                Página {page} de {totalPages} · {total} eventos
              </p>
              <div className="flex gap-2">
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page <= 1 || events === null}
                  onClick={() => void load(page - 1)}
                >
                  <ChevronLeft className="size-4" aria-hidden />
                  Anterior
                </Button>
                <Button
                  variant="outline"
                  size="sm"
                  disabled={page >= totalPages || events === null}
                  onClick={() => void load(page + 1)}
                >
                  Siguiente
                  <ChevronRight className="size-4" aria-hidden />
                </Button>
              </div>
            </div>

            <Button variant="outline" className="justify-between" onClick={goFullHistory}>
              Ver historial completo
              <span className="text-muted-foreground">{total} eventos</span>
              <ChevronRight className="size-4 text-muted-foreground" aria-hidden />
            </Button>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
