// Atarama Account — pestaña "Conectadas": «Aplicaciones conectadas» (como el
// "Apps conectadas" de Google). Lista las apps a las que esta cuenta ha
// autorizado entrar con su cuenta de Atarama Account, con la primera y la
// última vez, y un botón para DESCONECTAR cada una: la autorización se borra,
// sus access tokens dejan de valer al instante y la próxima vez que la app
// intente el login federado volverá a pedir permiso.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Blocks, BellRing, ExternalLink, Info, MailCheck, RefreshCw, Unplug } from 'lucide-react';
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

interface ConnectedApp {
  clientId: string;
  name: string;
  firstAuthorizedAt: string;
  lastAuthorizedAt: string;
}

// Aviso que una app del grupo dejó en Atarama Account (ingesta v6.9)
interface AppNotification {
  id: string;
  appName: string;
  title: string;
  body: string;
  url: string;
  readAt: string | null;
  createdAt: string;
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    dateStyle: 'long',
    timeStyle: 'short',
  });

export function ConnectedAppsView() {
  const { toast } = useToast();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
  const [notis, setNotis] = useState<AppNotification[] | null>(null);
  const [unread, setUnread] = useState(0);
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState<string | null>(null); // desconectado en curso
  const [confirmApp, setConfirmApp] = useState<ConnectedApp | null>(null); // diálogo "¿desconectar?"

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/profile/aplicaciones');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setApps(data.apps);
      // Las notificaciones NO bloquean la vista: si fallan, la lista sigue.
      fetch('/api/account/app-notifications')
        .then((r) => (r.ok ? r.json() : Promise.reject()))
        .then((d: { notifications?: AppNotification[]; unread?: number }) => {
          setNotis(d.notifications ?? []);
          setUnread(d.unread ?? 0);
        })
        .catch(() => setNotis([]));
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const markAllRead = async () => {
    try {
      const res = await fetch('/api/account/app-notifications', { method: 'POST' });
      if (!res.ok) throw new Error();
      setNotis((prev) => (prev ?? []).map((n) => ({ ...n, readAt: n.readAt ?? new Date().toISOString() })));
      setUnread(0);
    } catch {
      toast({ title: 'No se pudo marcar como leídas', variant: 'destructive' });
    }
  };

  const disconnect = async (app: ConnectedApp) => {
    setBusy(app.clientId);
    try {
      const res = await fetch('/api/profile/aplicaciones', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clientId: app.clientId }),
      });
      if (res.status === 404) {
        // Ya no estaba (otra pestaña la desconectó): la lista manda.
        toast({ title: 'Ya estaba desconectada' });
      } else if (!res.ok) {
        toast({
          title: 'No se pudo desconectar',
          description: 'Inténtalo de nuevo.',
        });
        return;
      } else {
        toast({
          title: `«${app.name}» desconectada`,
          description: 'Sus accesos dejaron de valer al instante.',
        });
      }
      setConfirmApp(null);
      await load();
    } catch {
      // Desconectar mata tokens vivos: un fallo de red se AVISA y el diálogo
      // queda abierto para reintentar — nunca un «no hizo nada».
      toast({
        title: 'Error de conexión',
        description: 'La app sigue conectada. Revisa tu red e inténtalo otra vez.',
        variant: 'destructive',
      });
    } finally {
      setBusy(null);
    }
  };

  if (error) {
    return (
      <div className="space-y-6">
        <Header />
        <div className="flex flex-col items-start gap-3 rounded-lg border border-destructive/30 bg-destructive/5 p-4 text-sm">
          <p>No se pudo cargar la lista de aplicaciones.</p>
          <Button variant="outline" size="sm" onClick={() => void load()}>
            <RefreshCw className="size-4" /> Reintentar
          </Button>
        </div>
      </div>
    );
  }

  return (
    <div className="space-y-6">
      <Header />

      {/* Qué significa estar "conectada" — contexto antes de la lista */}
      <div className="flex items-start gap-3 rounded-lg border bg-muted/30 p-4 text-sm text-muted-foreground">
        <Info className="mt-0.5 size-4 shrink-0" />
        <p>
          Estas aplicaciones pueden reconocerte con tu cuenta de Atarama Account
          sin volver a pedirte permiso. Al desconectar una, sus accesos caducan al
          instante y la próxima vez te pedirá autorización de nuevo.
        </p>
      </div>

      {apps === null ? (
        // Cargando
        <div className="space-y-3">
          {[0, 1].map((i) => (
            <Skeleton key={i} className="h-20 w-full" />
          ))}
        </div>
      ) : apps.length === 0 ? (
        // Sin conexiones todavía
        <div className="flex flex-col items-center gap-2 rounded-lg border border-dashed p-8 text-center">
          <Blocks className="size-8 text-muted-foreground" />
          <p className="font-medium">Todavía no hay aplicaciones conectadas</p>
          <p className="text-sm text-muted-foreground">
            Cuando entres en una app del grupo con «Entrar con Atarama Account»,
            aparecerá aquí para que siempre sepas dónde se usa tu cuenta.
          </p>
        </div>
      ) : (
        <ul className="space-y-3">
          {apps.map((app) => (
            <li
              key={app.clientId}
              className="flex flex-wrap items-center justify-between gap-4 rounded-lg border p-4"
            >
              <div className="min-w-0">
                <p className="font-medium leading-tight">{app.name}</p>
                <p className="text-sm text-muted-foreground">
                  Conectada desde {fecha(app.firstAuthorizedAt)}
                  <span className="mx-2 text-border">·</span>
                  Última vez {fecha(app.lastAuthorizedAt)}
                </p>
              </div>
              <Button
                variant="outline"
                size="sm"
                disabled={busy === app.clientId}
                onClick={() => setConfirmApp(app)}
              >
                <Unplug className="size-4" />
                {busy === app.clientId ? 'Desconectando…' : 'Desconectar'}
              </Button>
            </li>
          ))}
        </ul>
      )}

      {/* Notificaciones que las apps dejaron en Atarama Account (v6.9) */}
      {notis !== null && notis.length > 0 && (
        <div className="rounded-lg border p-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2">
              <BellRing className="size-4 text-violet-700" aria-hidden />
              <p className="font-medium">Notificaciones de las apps</p>
              {unread > 0 && (
                <span className="rounded-full bg-violet-600 px-2 py-0.5 text-xs font-semibold text-white">
                  {unread} sin leer
                </span>
              )}
            </div>
            {unread > 0 && (
              <Button variant="ghost" size="sm" onClick={() => void markAllRead()}>
                <MailCheck className="size-4" /> Marcar todas como leídas
              </Button>
            )}
          </div>
          <ul className="mt-3 space-y-2">
            {notis.map((n) => (
              <li
                key={n.id}
                className={`rounded-md border p-3 text-sm ${n.readAt ? 'opacity-70' : 'border-violet-300 bg-violet-50/50'}`}
              >
                <div className="flex flex-wrap items-baseline justify-between gap-2">
                  <p className="font-medium leading-tight">
                    {n.title}
                    <span className="ml-2 text-xs font-normal text-muted-foreground">de «{n.appName}»</span>
                  </p>
                  <span className="text-xs text-muted-foreground">{fecha(n.createdAt)}</span>
                </div>
                <p className="mt-1 text-muted-foreground">{n.body}</p>
                {n.url && (
                  <a
                    href={n.url}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="mt-1 inline-flex items-center gap-1 text-xs font-medium text-violet-700 underline-offset-2 hover:underline"
                  >
                    Abrir en la aplicación <ExternalLink className="size-3" aria-hidden />
                  </a>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {/* Confirmación: desconectar es una acción real (mata accesos vivos) */}
      <Dialog open={confirmApp !== null} onOpenChange={(open) => !open && setConfirmApp(null)}>
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Desconectar «{confirmApp?.name}»?</DialogTitle>
            <DialogDescription>
              La aplicación dejará de reconocer tu cuenta: sus accesos caducan al
              instante y, si vuelves a entrar en ella, te pedirá permiso de nuevo.
            </DialogDescription>
          </DialogHeader>
          <DialogFooter>
            <Button variant="ghost" onClick={() => setConfirmApp(null)}>
              Cancelar
            </Button>
            <Button
              variant="destructive"
              disabled={busy !== null}
              onClick={() => confirmApp && void disconnect(confirmApp)}
            >
              <Unplug className="size-4" /> Desconectar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}

function Header() {
  return (
    <div>
      <h1 className="text-2xl font-bold tracking-tight">Aplicaciones conectadas</h1>
      <p className="text-sm text-muted-foreground">
        Las apps del grupo donde estás usando tu cuenta de Atarama Account.
      </p>
    </div>
  );
}
