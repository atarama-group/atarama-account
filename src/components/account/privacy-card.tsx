// Atarama Account — tarjeta «Tus datos y tus correos» (Seguridad).
// Dos controles de privacidad, uno junto al otro:
//  1. Descargar TODO lo que la cuenta guarda sobre el usuario (ZIP con
//     datos.json + foto + comprobantes): Ley N.º 29733, derechos de acceso y
//     portabilidad. El contenido exacto lo arma /api/account/export.
//  2. Bloqueo de correos (opt-out): con él activo, NINGÚN correo sale hacia
//     este usuario — ni de las apps hermanas, que envían por Atarama Account.
//     El filtro central vive en send.ts; este interruptor solo cambia el
//     estado y queda en el historial de actividad.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Loader2, MailX, Mail, ShieldCheck, CircleAlert } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';

export function PrivacyCard() {
  const { toast } = useToast();
  const [optOut, setOptOut] = useState<boolean | null>(null);
  const [busyOpt, setBusyOpt] = useState(false);
  const [busyExport, setBusyExport] = useState(false);

  useEffect(() => {
    fetch('/api/account/email-optout')
      .then((r) => (r.ok ? r.json() : Promise.reject()))
      .then((d: { emailOptOut?: boolean }) => setOptOut(Boolean(d.emailOptOut)))
      .catch(() => setOptOut(false));
  }, []);

  const toggleOpt = useCallback(async () => {
    if (optOut === null) return;
    const next = !optOut;
    setBusyOpt(true);
    try {
      const res = await fetch('/api/account/email-optout', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ optOut: next }),
      });
      const d = (await res.json().catch(() => ({}))) as { emailOptOut?: boolean; error?: string };
      if (!res.ok) {
        toast({ title: 'No se pudo guardar', description: d.error ?? 'Inténtalo de nuevo.', variant: 'destructive' });
        return;
      }
      setOptOut(Boolean(d.emailOptOut));
      toast({
        title: next ? 'Correos bloqueados' : 'Correos reactivados',
        description: next
          ? 'Ningún correo saldrá hacia tu dirección: ni de Atarama Account ni de las apps del grupo.'
          : 'Vuelves a recibir los correos del sistema y de las apps.',
      });
    } catch {
      toast({ title: 'Error de red', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusyOpt(false);
    }
  }, [optOut, toast]);

  const descargar = useCallback(async () => {
    setBusyExport(true);
    try {
      const res = await fetch('/api/account/export', { method: 'POST' });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        toast({
          title: 'No se pudo armar la descarga',
          description: d.error ?? 'Inténtalo de nuevo en un momento.',
          variant: 'destructive',
        });
        return;
      }
      const blob = await res.blob();
      const cd = res.headers.get('content-disposition') ?? '';
      const m = /filename="([^"]+)"/.exec(cd);
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = m?.[1] ?? 'atarama-datos.zip';
      a.click();
      URL.revokeObjectURL(url);
      toast({
        title: 'Descarga lista',
        description: 'ZIP con todos tus datos: cuenta, sesiones, actividad, créditos y comprobantes.',
      });
    } catch {
      toast({ title: 'Error de red', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusyExport(false);
    }
  }, [toast]);

  return (
    <div className="rounded-xl border bg-card p-6 shadow-sm">
      <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground/70">
        Tus datos y tus correos — privacidad
      </h2>
      <div className="mt-4 grid gap-4 lg:grid-cols-2">
        {/* 1. Export TODO */}
        <div className="flex flex-col justify-between gap-3 rounded-lg border p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-100">
              <Download className="size-4.5 text-sky-700" aria-hidden />
            </span>
            <div>
              <p className="text-sm font-semibold">Descargar todos mis datos</p>
              <p className="mt-1 text-sm text-muted-foreground">
                Un ZIP con <strong>todo</strong> lo que guardamos sobre ti: tu cuenta, sesiones,
                historial de actividad, créditos y movimientos, tus comprobantes con sus fotos, las
                apps conectadas y el estado de tus correos. Tu contraseña y tus secretos de 2FA no
                viajan en el archivo — una filtración del ZIP no puede comprometer tu cuenta.
              </p>
            </div>
          </div>
          <Button onClick={() => void descargar()} disabled={busyExport} className="self-start">
            {busyExport ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Download className="size-4" aria-hidden />
            )}
            {busyExport ? 'Preparando ZIP…' : 'Descargar ZIP con todo'}
          </Button>
        </div>

        {/* 2. Opt-out de correos */}
        <div className="flex flex-col justify-between gap-3 rounded-lg border p-4">
          <div className="flex items-start gap-3">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-amber-100">
              {optOut ? (
                <MailX className="size-4.5 text-amber-700" aria-hidden />
              ) : (
                <Mail className="size-4.5 text-amber-700" aria-hidden />
              )}
            </span>
            <div>
              <p className="flex items-center gap-2 text-sm font-semibold">
                Correos del sistema
                {optOut !== null && (
                  <Badge variant="outline" className={optOut ? 'text-red-700' : 'text-emerald-700'}>
                    {optOut ? 'Bloqueados' : 'Activos'}
                  </Badge>
                )}
              </p>
              <p className="mt-1 text-sm text-muted-foreground">
                Al activar el bloqueo, <strong>ningún correo</strong> sale hacia tu dirección: ni
                avisos de Atarama Account ni de las apps del grupo (todas envían por aquí).{' '}
                <span className="flex items-start gap-1.5 text-amber-800">
                  <CircleAlert className="mt-0.5 size-3.5 shrink-0" aria-hidden />
                  Ojo: si una app usa correo para recuperar tu contraseña, tampoco llegará mientras
                  dure el bloqueo.
                </span>
              </p>
            </div>
          </div>
          <Button
            variant={optOut ? 'outline' : 'destructive'}
            onClick={() => void toggleOpt()}
            disabled={busyOpt || optOut === null}
            className="self-start"
          >
            {busyOpt ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <MailX className="size-4" aria-hidden />
            )}
            {optOut === null
              ? 'Cargando…'
              : optOut
                ? 'Desbloquear correos'
                : 'No quiero recibir correos'}
          </Button>
        </div>
      </div>
      <p className="mt-3 flex items-center gap-1.5 text-xs text-muted-foreground">
        <ShieldCheck className="size-3.5 shrink-0 text-emerald-600" aria-hidden />
        Ambos cambios quedan anotados en tu historial de actividad, y tu elección de datos es un
        derecho (Ley N.º 29733, Perú).
      </p>
    </div>
  );
}
