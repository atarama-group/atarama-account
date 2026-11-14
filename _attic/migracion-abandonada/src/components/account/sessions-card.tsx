// Atarama Account — tarjeta "Sesiones activas": dispositivos con sesión viva.
// Grid de fichas (2 columnas en pantallas medianas): puedes cerrar cualquier
// sesión ajena o todas de golpe; si cierras la propia, te vamos a la portada.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, LogOut, MonitorSmartphone, MonitorX, RefreshCw } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { describeUserAgent } from '@/lib/user-agent';
import { useToast } from '@/hooks/use-toast';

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

export function SessionsCard() {
  const [sessions, setSessions] = useState<SessionItem[] | null>(null);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const { toast } = useToast();

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/auth/sessions');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setSessions(data.sessions);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const revoke = async (sessionId: string | null) => {
    // null = cerrar todas las demás de golpe
    setBusyId(sessionId ?? '__todas__');
    try {
      const res = await fetch('/api/auth/sessions', {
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
        window.location.href = '/'; // nos cerramos a nosotros mismos: a la portada
        return;
      }
      toast({
        title: sessionId ? 'Sesión cerrada' : 'Sesiones cerradas',
        description: 'Ese dispositivo tendrá que volver a entrar.',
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

  const others = sessions?.filter((s) => !s.current).length ?? 0;

  return (
    <div className="rounded-xl border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-sky-100">
          <MonitorSmartphone className="size-5 text-sky-700" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Sesiones activas</h2>
          <p className="text-sm text-muted-foreground">
            Dónde está tu cuenta abierta. Cierra cualquiera que no reconozcas.
          </p>
        </div>
        {sessions && sessions.length > 1 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void revoke(null)}
            disabled={busyId !== null}
          >
            {busyId === '__todas__' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <MonitorX className="size-4" aria-hidden />
            )}
            Cerrar las demás
          </Button>
        )}
      </div>

      {/* Grid de fichas: la actual primero, luego el resto por fecha */}
      <div className="mt-4 grid gap-2 sm:grid-cols-2">
        {sessions === null &&
          !error &&
          [0, 1].map((i) => <Skeleton key={i} className="h-20 rounded-lg" />)}

        {error && sessions === null && (
          <div className="sm:col-span-2 flex items-center justify-between rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No se pudo cargar la lista.
            <Button variant="outline" size="sm" onClick={() => void load()}>
              <RefreshCw className="size-4" aria-hidden />
              Reintentar
            </Button>
          </div>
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
            {session.current ? (
              <span className="shrink-0 rounded-full bg-emerald-100 px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide text-emerald-700">
                esta sesión
              </span>
            ) : (
              <Button
                variant="ghost"
                size="sm"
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
            )}
          </div>
        ))}
      </div>
    </div>
  );
}
