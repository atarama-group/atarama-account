// Atarama Account — pestaña "Historial": tabla completa de la actividad con
// paginación (10 por página), borrado uno a uno, borrado total con
// confirmación y descarga de una copia en JSON. La tarjeta de Seguridad
// muestra las últimas 10 y enlaza aquí cuando hay más.
'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Download,
  RefreshCw,
  Trash2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';
import { EVENT_META, fallbackMeta, fecha, type ActivityEvent } from './activity-meta';

const PAGE_SIZE = 10;

export function HistoryView() {
  const { toast } = useToast();
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [total, setTotal] = useState(0);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null); // borrado de una fila
  const [purging, setPurging] = useState(false); // borrado total en curso
  const [confirmAll, setConfirmAll] = useState(false); // diálogo "¿todo?"
  const [downloading, setDownloading] = useState(false);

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

  useEffect(() => {
    void load(1);
  }, [load]);

  const deleteOne = async (id: string) => {
    setBusyId(id);
    try {
      const res = await fetch('/api/auth/activity', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id }),
      });
      if (!res.ok) {
        toast({ title: 'No se pudo eliminar', description: 'Inténtalo de nuevo.' });
        return;
      }
      toast({ title: 'Evento eliminado', description: 'Salió de tu historial.' });
      await load(page);
    } finally {
      setBusyId(null);
    }
  };

  const deleteAll = async () => {
    setPurging(true);
    try {
      const res = await fetch('/api/auth/activity', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ all: true }),
      });
      setConfirmAll(false);
      if (!res.ok) {
        toast({ title: 'No se pudo borrar el historial', description: 'Inténtalo de nuevo.' });
        return;
      }
      toast({ title: 'Historial borrado', description: 'Solo queda registrada esta limpieza.' });
      await load(1);
    } finally {
      setPurging(false);
    }
  };

  const download = async () => {
    setDownloading(true);
    try {
      const res = await fetch('/api/auth/activity?export=json');
      if (!res.ok) throw new Error();
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `atarama-historial-${new Date().toISOString().slice(0, 10)}.json`;
      document.body.appendChild(a);
      a.click();
      a.remove();
      URL.revokeObjectURL(url);
      toast({ title: 'Copia descargada', description: 'Tu historial completo, en JSON.' });
    } catch {
      toast({ title: 'No se pudo descargar la copia', description: 'Inténtalo de nuevo.' });
    } finally {
      setDownloading(false);
    }
  };

  const totalPages = Math.max(1, Math.ceil(total / PAGE_SIZE));

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Historial</h1>
          <p className="text-sm text-muted-foreground">
            Todos los eventos de tu cuenta. Se conservan 90 días; aquí puedes borrarlos
            antes.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <Button variant="ghost" size="sm" onClick={() => void load(page)}>
            <RefreshCw className="size-4" aria-hidden />
            Actualizar
          </Button>
          <Button
            variant="outline"
            size="sm"
            onClick={() => void download()}
            disabled={downloading || total === 0}
          >
            <Download className="size-4" aria-hidden />
            Descargar copia (JSON)
          </Button>
          <Button
            variant="destructive"
            size="sm"
            onClick={() => setConfirmAll(true)}
            disabled={total === 0}
          >
            <Trash2 className="size-4" aria-hidden />
            Borrar todo
          </Button>
        </div>
      </div>

      <div className="rounded-xl border bg-card p-6 shadow-sm">
        {/* Cabecera de la tabla (solo pantallas medianas+) */}
        <div className="hidden gap-x-3 px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground/60 sm:grid sm:grid-cols-[auto_1fr_auto_auto_auto]">
          <span className="w-9" aria-hidden />
          <span>Evento</span>
          <span>IP</span>
          <span>Cuándo</span>
          <span className="w-9" aria-hidden />
        </div>

        <div className="grid gap-1.5">
          {events === null &&
            !error &&
            [0, 1, 2, 3, 4].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}

          {error && events === null && (
            <div className="flex items-center justify-between rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No se pudo cargar el historial.
              <Button variant="outline" size="sm" onClick={() => void load(page)}>
                <RefreshCw className="size-4" aria-hidden />
                Reintentar
              </Button>
            </div>
          )}

          {events?.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No hay eventos registrados.
            </p>
          )}

          {events?.map((event) => {
            const meta = EVENT_META[event.type] ?? fallbackMeta(event.type);
            const Icon = meta.icon;
            const busy = busyId === event.id;
            return (
              <div
                key={event.id}
                className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-1 rounded-lg p-2 hover:bg-muted/50 sm:grid-cols-[auto_1fr_auto_auto_auto]"
              >
                <span
                  className={`flex size-9 items-center justify-center rounded-lg ${
                    meta.danger ? 'bg-red-100' : 'bg-muted'
                  }`}
                >
                  <Icon
                    className={`size-4 ${meta.danger ? 'text-red-600' : 'text-muted-foreground'}`}
                    aria-hidden
                  />
                </span>
                <span className="min-w-0">
                  <span
                    className={`block text-sm font-medium ${meta.danger ? 'text-red-600' : ''}`}
                  >
                    {meta.label}
                  </span>
                  {event.detail && (
                    <span className="block truncate text-xs text-muted-foreground">
                      {event.detail}
                    </span>
                  )}
                </span>
                <span className="hidden max-w-40 truncate font-mono text-xs text-muted-foreground sm:block">
                  {event.ip || '—'}
                </span>
                <time
                  dateTime={event.createdAt}
                  className="text-xs text-muted-foreground sm:tabular-nums"
                >
                  {fecha(event.createdAt)}
                </time>
                <Button
                  variant="ghost"
                  size="icon"
                  className="size-8 text-muted-foreground hover:text-destructive"
                  aria-label={`Eliminar evento del ${fecha(event.createdAt)}`}
                  disabled={busy || purging}
                  onClick={() => void deleteOne(event.id)}
                >
                  <Trash2 className="size-4" aria-hidden />
                </Button>
              </div>
            );
          })}
        </div>

        {/* Paginación: solo tiene sentido con más de una página */}
        {total > PAGE_SIZE && (
          <div className="mt-4 flex flex-wrap items-center justify-between gap-3 border-t pt-3">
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
        )}
      </div>

      {/* Confirmación del borrado total: no hay vuelta atrás */}
      <Dialog open={confirmAll} onOpenChange={setConfirmAll}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>¿Borrar TODO el historial?</DialogTitle>
            <DialogDescription>
              Se eliminarán los {total} eventos de tu cuenta. Esta acción no se puede
              deshacer; la propia limpieza quedará como único evento registrado.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="outline" onClick={() => setConfirmAll(false)}>
              Cancelar
            </Button>
            <Button variant="destructive" disabled={purging} onClick={() => void deleteAll()}>
              {purging ? 'Borrando…' : 'Sí, borrar todo'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
