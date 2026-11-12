// Atarama Account — modal "Sesiones de @usuario" (Admin · Usuarios): lista los
// dispositivos con sesión viva de ESA cuenta y los cierra desde el panel, uno
// a uno o todos de golpe. Misma mecánica que el modal propio de Seguridad,
// pero apuntando a la cuenta objetivo; cada cierre queda en su historial.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, LogOut, MonitorSmartphone, MonitorX, RefreshCw } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { describeUserAgent } from '@/lib/user-agent';
import { useToast } from '@/hooks/use-toast';
import type { AdminUser } from './users-view';

interface SessionItem {
  id: string;
  userAgent: string;
  ip: string;
  createdAt: string;
  lastSeenAt: string;
  current: boolean;
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

interface UserSessionsModalProps {
  /** Cuenta cuyas sesiones se gestionan; null = modal cerrado. */
  user: AdminUser | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function UserSessionsModal({ user, open, onOpenChange }: UserSessionsModalProps) {
  const [sessions, setSessions] = useState<SessionItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  const load = useCallback(async () => {
    if (!user) return;
    setError(false);
    try {
      const res = await fetch(`/api/admin/users/${user.id}/sessions`);
      if (!res.ok) throw new Error();
      const data = await res.json();
      setSessions(data.sessions);
      setTotal(typeof data.total === 'number' ? data.total : data.sessions.length);
    } catch {
      setError(true);
    }
  }, [user]);

  // Cada apertura recarga: si entró otro dispositivo mientras tanto, se ve.
  useEffect(() => {
    if (open && user) {
      setSessions(null);
      void load();
    }
  }, [open, user, load]);

  const revoke = async (sessionId: string | null) => {
    if (!user) return;
    // null = cerrar TODAS las sesiones de la cuenta de golpe
    setBusyId(sessionId ?? '__todas__');
    try {
      const res = await fetch(`/api/admin/users/${user.id}/sessions`, {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(sessionId ? { sessionId } : { all: true }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          title: 'No se pudo cerrar la sesión',
          description: data.error,
          variant: 'destructive',
        });
        return;
      }
      if (data.currentClosed) {
        window.location.href = '/'; // era nuestra propia sesión: a la portada
        return;
      }
      toast({
        title: sessionId ? 'Sesión cerrada' : 'Sesiones cerradas',
        description: `La cuenta ${user.username} quedará fuera de ese dispositivo.`,
      });
      await load();
    } catch {
      toast({
        title: 'Error de conexión',
        description: 'Inténtalo de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setBusyId(null);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MonitorSmartphone className="size-5 text-sky-700" aria-hidden />
            Sesiones de {user?.username ?? '…'}
          </DialogTitle>
          <DialogDescription>
            Dónde tiene esta cuenta la sesión abierta ahora mismo. Todo cierre queda en su
            historial de actividad.
          </DialogDescription>
        </DialogHeader>

        {sessions !== null && sessions.length > 0 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void revoke(null)}
            disabled={busyId !== null}
            className="self-start text-destructive hover:bg-red-50 hover:text-red-700"
          >
            {busyId === '__todas__' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <MonitorX className="size-4" aria-hidden />
            )}
            Cerrar todas ({sessions.length})
          </Button>
        )}

        <div className="grid max-h-[60vh] gap-2 overflow-y-auto pr-1">
          {sessions === null &&
            !error &&
            [0, 1].map((i) => <Skeleton key={i} className="h-16 rounded-lg" />)}

          {error && sessions === null && (
            <div className="flex items-center justify-between rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No se pudo cargar la lista.
              <Button variant="outline" size="sm" onClick={() => void load()}>
                <RefreshCw className="size-4" aria-hidden />
                Reintentar
              </Button>
            </div>
          )}

          {sessions?.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Esta cuenta no tiene ninguna sesión activa.
            </p>
          )}

          {sessions?.map((session) => (
            <div
              key={session.id}
              className={`flex items-center gap-3 rounded-lg border p-3 ${
                session.current ? 'border-emerald-300 bg-emerald-50/50' : ''
              }`}
            >
              <div className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-muted">
                <MonitorSmartphone className="size-4 text-muted-foreground" aria-hidden />
              </div>
              <div className="min-w-0 flex-1">
                <p className="truncate text-sm font-semibold">
                  {describeUserAgent(session.userAgent)}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  IP {session.ip || 'desconocida'} · Iniciada el {fecha(session.createdAt)}
                </p>
              </div>
              {session.current && (
                <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                  tu sesión
                </span>
              )}
              <Button
                variant="ghost"
                size="sm"
                aria-label={`Cerrar la sesión de ${describeUserAgent(session.userAgent)}`}
                className="shrink-0 text-destructive hover:text-destructive"
                onClick={() => void revoke(session.id)}
                disabled={busyId !== null}
              >
                {busyId === session.id ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <LogOut className="size-4" aria-hidden />
                )}
                Cerrar
              </Button>
            </div>
          ))}

          {sessions !== null && total > sessions.length && (
            <p className="pt-1 text-center text-xs text-muted-foreground">
              Se muestran las {sessions.length} más recientes de {total}. Cierra y reabre el
              modal para ver el resto.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
