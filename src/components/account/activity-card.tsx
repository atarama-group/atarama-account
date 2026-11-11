// Atarama Account — tarjeta "Historial de actividad": últimos eventos de la
// cuenta en una rejilla limpia (evento · detalle · cuándo). Los eventos los
// escribe el helper único logActivity() desde login/register/logout/etc.
'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  History,
  KeyRound,
  LogIn,
  LogOut,
  MonitorX,
  RefreshCw,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  UserRoundPlus,
  type LucideIcon,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';

interface ActivityEvent {
  id: string;
  type: string;
  detail: string;
  ip: string;
  createdAt: string;
}

const EVENT_META: Record<string, { label: string; icon: LucideIcon; danger?: boolean }> = {
  login: { label: 'Inicio de sesión', icon: LogIn },
  login_failed: { label: 'Inicio de sesión fallido', icon: ShieldAlert, danger: true },
  register: { label: 'Cuenta creada', icon: UserRoundPlus },
  logout: { label: 'Cierre de sesión', icon: LogOut },
  password_changed: { label: 'Contraseña cambiada', icon: KeyRound },
  session_revoked: { label: 'Sesión cerrada', icon: MonitorX },
  '2fa_enabled': { label: 'Verificación en dos pasos activada', icon: ShieldCheck },
  '2fa_disabled': { label: 'Verificación en dos pasos desactivada', icon: ShieldOff, danger: true },
  '2fa_recovery_regenerated': { label: 'Códigos de recuperación regenerados', icon: RefreshCw },
};

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

export function ActivityCard() {
  const [events, setEvents] = useState<ActivityEvent[] | null>(null);
  const [error, setError] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/auth/activity');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setEvents(data.events);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <div className="rounded-xl border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-violet-100">
          <History className="size-5 text-violet-700" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <h2 className="font-semibold">Historial de actividad</h2>
          <p className="text-sm text-muted-foreground">
            Los últimos 25 eventos de tu cuenta, del más reciente al más viejo.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4" aria-hidden />
          Actualizar
        </Button>
      </div>

      {/* Cabecera de la rejilla (solo pantallas medianas+) */}
      <div className="mt-4 hidden gap-x-3 px-2 pb-1 sm:grid sm:grid-cols-[auto_1fr_auto] text-xs font-semibold uppercase tracking-wide text-muted-foreground/60">
        <span className="w-9" aria-hidden />
        <span>Evento</span>
        <span>Cuándo</span>
      </div>

      <div className="grid gap-1.5">
        {events === null &&
          !error &&
          [0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}

        {error && events === null && (
          <div className="flex items-center justify-between rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No se pudo cargar el historial.
            <Button variant="outline" size="sm" onClick={() => void load()}>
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

        {events?.map((event) => {
          const meta = EVENT_META[event.type] ?? { label: event.type, icon: History };
          const Icon = meta.icon;
          return (
            <div
              key={event.id}
              className="grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-0.5 rounded-lg p-2 hover:bg-muted/50 sm:grid-cols-[auto_1fr_auto]"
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
                <span className={`block text-sm font-medium ${meta.danger ? 'text-red-600' : ''}`}>
                  {meta.label}
                </span>
                {event.detail && (
                  <span className="block truncate text-xs text-muted-foreground">
                    {event.detail}
                  </span>
                )}
              </span>
              <time
                dateTime={event.createdAt}
                className="pl-11 text-xs text-muted-foreground sm:pl-0 sm:text-right sm:tabular-nums"
              >
                {fecha(event.createdAt)}
              </time>
            </div>
          );
        })}
      </div>
    </div>
  );
}
