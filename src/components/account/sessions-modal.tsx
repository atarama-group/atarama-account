// Atarama Account — modal "Sesiones activas": se abre desde el botón que vive
// al costado de "Cambiar contraseña". Lista de dispositivos con sesión viva:
// cierras cualquiera con un clic; si cierras la propia, te vamos a la portada.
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
import { StepUpField, useActorTwoFa } from './step-up-field';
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

interface SessionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

export function SessionsModal({ open, onOpenChange }: SessionsModalProps) {
  const [sessions, setSessions] = useState<SessionItem[] | null>(null);
  const [total, setTotal] = useState(0);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [code, setCode] = useState(''); // step-up (solo si el actor tiene 2FA)
  const twoFa = useActorTwoFa(open);
  const { toast } = useToast();

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/auth/sessions');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setSessions(data.sessions);
      setTotal(typeof data.total === 'number' ? data.total : data.sessions.length);
    } catch {
      setError(true);
    }
  }, []);

  // Cada apertura recarga: si entró otro dispositivo mientras tanto, se ve.
  useEffect(() => {
    if (open) {
      setSessions(null);
      setCode('');
      void load();
    }
  }, [open, load]);

  const revoke = async (sessionId: string | null) => {
    // null = cerrar todas las demás de golpe
    setBusyId(sessionId ?? '__todas__');
    try {
      const res = await fetch('/api/auth/sessions', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...(sessionId ? { sessionId } : { all: true }),
          // El servidor lo exige para las sesiones AJENAS (el logout propio no
          // lleva código); enviarlo de más no hace daño.
          ...(twoFa === true && code.trim() ? { code: code.trim() } : {}),
        }),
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
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2">
            <MonitorSmartphone className="size-5 text-sky-700" aria-hidden />
            Sesiones activas
          </DialogTitle>
          <DialogDescription>
            Dónde está tu cuenta abierta ahora mismo. Cierra con un clic la que no reconozcas.
          </DialogDescription>
        </DialogHeader>

        {/* Step-up: cerrar OTRAS sesiones con 2FA activa exige el segundo
            factor (cortar el acceso es acción sensible). Cerrar la sesión
            actual —salir— nunca pide código. */}
        {twoFa === true && (
          <div className="rounded-lg border border-sky-200 bg-sky-50/50 p-3">
            <StepUpField
              id="stepup-sessions"
              value={code}
              onChange={setCode}
              context="Para cerrar sesiones en otros dispositivos"
            />
          </div>
        )}

        {sessions && sessions.length > 1 && (
          <Button
            variant="outline"
            size="sm"
            onClick={() => void revoke(null)}
            disabled={busyId !== null}
            className="self-start"
          >
            {busyId === '__todas__' ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <MonitorX className="size-4" aria-hidden />
            )}
            Cerrar las demás {others > 0 && `(${others})`}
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
                  esta sesión
                </span>
              )}
              <Button
                variant={session.current ? 'outline' : 'ghost'}
                size="sm"
                aria-label={session.current ? 'Cerrar y salir de Atarama' : 'Cerrar esta sesión'}
                className={
                  session.current
                    ? 'shrink-0'
                    : 'shrink-0 text-destructive hover:text-destructive'
                }
                onClick={() => void revoke(session.id)}
                disabled={busyId !== null}
              >
                {busyId === session.id ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <LogOut className="size-4" aria-hidden />
                )}
                {session.current ? 'Cerrar y salir' : 'Cerrar'}
              </Button>
            </div>
          ))}

          {sessions !== null && total > sessions.length && (
            <p className="pt-1 text-center text-xs text-muted-foreground">
              Se muestran las {sessions.length} más recientes de {total}. Cierra las que no
              reconozcas y reabre el modal para ver el resto.
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
