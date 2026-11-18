// Atarama Account — tarjeta «Notificaciones por correo» (Seguridad, v6.9).
// Tres interruptores de categoría: dinero, soporte y apps hermanas. La
// categoría SEGURIDAD no aparece: esos avisos (sesión nueva, contraseña,
// 2FA, suspensión…) salen SIEMPRE — son la alarma de la casa y por eso mismo
// no se ofrecen como opción apagable. Cada cambio queda en el historial.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { BellRing, Blocks, LifeBuoy, Loader2, Coins } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { useToast } from '@/hooks/use-toast';

interface Prefs {
  money: boolean;
  support: boolean;
  apps: boolean;
}

export function NotificationsCard() {
  const { toast } = useToast();
  const [prefs, setPrefs] = useState<Prefs | null>(null);
  const [busy, setBusy] = useState<string | null>(null);

  useEffect(() => {
    fetch('/api/account/notify-prefs')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: Prefs) => setPrefs(d))
      .catch(() => setPrefs(null));
  }, []);

  const toggle = useCallback(
    async (key: 'money' | 'support' | 'apps', next: boolean) => {
      if (!prefs) return;
      setBusy(key);
      try {
        const res = await fetch('/api/account/notify-prefs', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ [key]: next }),
        });
        const d = (await res.json().catch(() => ({}))) as Partial<Prefs> & { error?: string };
        if (!res.ok || d.money === undefined) {
          toast({
            title: 'No se pudo guardar',
            description: d.error ?? 'Inténtalo de nuevo.',
            variant: 'destructive',
          });
          return;
        }
        setPrefs({ money: Boolean(d.money), support: Boolean(d.support), apps: Boolean(d.apps) });
        toast({
          title: next ? 'Notificaciones activadas' : 'Notificaciones desactivadas',
          description: next
            ? 'Volverás a recibir estos avisos por correo.'
            : 'Dejaremos de enviarte estos avisos (el historial del panel sigue igual).',
        });
      } catch {
        toast({ title: 'Error de red', description: 'Inténtalo de nuevo.', variant: 'destructive' });
      } finally {
        setBusy(null);
      }
    },
    [prefs, toast],
  );

  const filas: {
    key: 'money' | 'support' | 'apps';
    icon: React.ReactNode;
    chip: string;
    titulo: string;
    texto: string;
  }[] = [
    {
      key: 'money',
      icon: <Coins className="size-4.5 text-emerald-700" aria-hidden />,
      chip: 'bg-emerald-100',
      titulo: 'Dinero: recargas y créditos',
      texto:
        'Recarga confirmada o rechazada, comprobante externo aprobado, reversión por reembolso en MercadoPago.',
    },
    {
      key: 'support',
      icon: <LifeBuoy className="size-4.5 text-sky-700" aria-hidden />,
      chip: 'bg-sky-100',
      titulo: 'Soporte y libro de reclamaciones',
      texto: 'El soporte respondió tu ticket, lo dio por finalizado o llegó la respuesta formal de una hoja.',
    },
    {
      key: 'apps',
      icon: <Blocks className="size-4.5 text-violet-700" aria-hidden />,
      chip: 'bg-violet-100',
      titulo: 'Aplicaciones del grupo',
      texto:
        'Autorizaste una app nueva y los avisos que las apps del grupo dejan en tu cuenta (se ven en Conectadas).',
    },
  ];

  return (
    <div className="rounded-xl border bg-card p-6 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground/70">
        Notificaciones por correo
      </h2>
      <div className="mt-4 grid gap-4 lg:grid-cols-3">
        {filas.map((f) => (
          <div key={f.key} className="flex flex-col justify-between gap-3 rounded-lg border p-4">
            <div className="flex items-start gap-3">
              <span className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${f.chip}`}>
                {f.icon}
              </span>
              <div>
                <p className="text-sm font-semibold">{f.titulo}</p>
                <p className="mt-1 text-sm text-muted-foreground">{f.texto}</p>
              </div>
            </div>
            <Button
              onClick={() => void toggle(f.key, !(prefs?.[f.key] ?? true))}
              disabled={!prefs || busy === f.key}
              variant={prefs?.[f.key] ? 'outline' : 'default'}
              className="self-start"
            >
              {busy === f.key ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <BellRing className="size-4" aria-hidden />
              )}
              {prefs?.[f.key] ? 'Apagar estos avisos' : 'Activar estos avisos'}
            </Button>
          </div>
        ))}
      </div>
      <p className="mt-4 text-xs text-muted-foreground">
        Los avisos de <strong>seguridad</strong> (sesión nueva, contraseña, 2FA, suspensión de la
        cuenta) llegan siempre y no dependen de estos interruptores ni del bloqueo de correos.
        Solo un correo <strong>verificado</strong> recibe notificaciones.
      </p>
    </div>
  );
}
