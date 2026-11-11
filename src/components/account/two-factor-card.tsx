// Atarama Account — tarjeta "Verificación en dos pasos" en Seguridad.
// Estados: desactivada (botón Activar → modal con QR) y activada (códigos que
// quedan + regenerar + desactivar).
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { TwoFactorSetupModal } from './two-factor-setup-modal';
import { TwoFactorManageModal, type ManageAction } from './two-factor-manage-modal';

interface TwoFactorStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

export function TwoFactorCard() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [manageAction, setManageAction] = useState<ManageAction | null>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      const res = await fetch('/api/auth/2fa/status');
      if (!res.ok) throw new Error();
      setStatus(await res.json());
    } catch {
      setFailed(true);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const refresh = () => {
    setSetupOpen(false);
    setManageAction(null);
    load();
  };

  return (
    <div className="rounded-xl border bg-card p-6 shadow-sm">
      <div className="flex flex-wrap items-center gap-4">
        <div className="flex size-10 shrink-0 items-center justify-center rounded-lg bg-sky-100">
          <ShieldCheck className="size-5 text-sky-700" aria-hidden />
        </div>
        <div className="min-w-0 flex-1">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="font-semibold">Verificación en dos pasos</h2>
            {status?.enabled && <Badge className="bg-emerald-600">Activada</Badge>}
          </div>
          {status === null ? (
            failed ? (
              <p className="text-sm text-muted-foreground">
                No pudimos comprobar el estado.{' '}
                <button onClick={load} className="underline underline-offset-2">
                  Reintentar
                </button>
              </p>
            ) : (
              <Skeleton className="h-4 w-2/3" />
            )
          ) : status.enabled ? (
            <p className="text-sm text-muted-foreground">
              Tu cuenta pide un código de tu app autenticadora al entrar. Te quedan{' '}
              <span className="font-semibold text-foreground">
                {status.recoveryCodesLeft}{' '}
                {status.recoveryCodesLeft === 1 ? 'código de recuperación' : 'códigos de recuperación'}
              </span>
              .
            </p>
          ) : (
            <p className="text-sm text-muted-foreground">
              Añade un segundo candado: al entrar pediremos un código de 6 dígitos de tu app
              autenticadora (Google Authenticator, Authy, Microsoft Authenticator…). Funciona sin
              conexiones ni credenciales externas.
            </p>
          )}
        </div>

        {status?.enabled ? (
          <div className="flex flex-wrap gap-2">
            <Button variant="outline" onClick={() => setManageAction('regenerate')}>
              <RefreshCw className="size-4" aria-hidden />
              Regenerar códigos
            </Button>
            <Button variant="destructive" onClick={() => setManageAction('disable')}>
              <ShieldOff className="size-4" aria-hidden />
              Desactivar
            </Button>
          </div>
        ) : (
          <Button onClick={() => setSetupOpen(true)} disabled={status === null}>
            {status === null ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <ShieldCheck className="size-4" aria-hidden />
            )}
            Activar
          </Button>
        )}
      </div>

      <TwoFactorSetupModal open={setupOpen} onOpenChange={setSetupOpen} onDone={refresh} />
      <TwoFactorManageModal
        action={manageAction}
        onOpenChange={(open) => !open && setManageAction(null)}
        onDone={refresh}
      />
    </div>
  );
}
