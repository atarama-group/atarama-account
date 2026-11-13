// Atarama Account — pestaña "Conectadas": «Aplicaciones conectadas» (como el
// "Apps conectadas" de Google). Lista las apps a las que esta cuenta ha
// autorizado entrar con su cuenta de Atarama Account, con la primera y la
// última vez, y un botón para DESCONECTAR cada una: la autorización se borra,
// sus access tokens dejan de valer al instante y la próxima vez que la app
// intente el login federado volverá a pedir permiso.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Blocks, Info, RefreshCw, Unplug } from 'lucide-react';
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

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    dateStyle: 'long',
    timeStyle: 'short',
  });

export function ConnectedAppsView() {
  const { toast } = useToast();
  const [apps, setApps] = useState<ConnectedApp[] | null>(null);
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
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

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
