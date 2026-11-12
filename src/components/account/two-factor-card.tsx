// Atarama Account — tile "Verificación en dos pasos" en Seguridad.
// Igual que las demás tarjetas: sin botones; el click abre el modal que toca
// según el estado (comprobando / error / desactivada → alta con QR, activada →
// opciones de gestión). El estado se comprueba al cargar la página.
'use client';

import { useCallback, useEffect, useState, type ReactNode } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { ActionTile } from './action-tile';
import { TwoFactorSetupModal } from './two-factor-setup-modal';
import { TwoFactorOptionsModal } from './two-factor-options-modal';
import { TwoFactorManageModal, type ManageAction } from './two-factor-manage-modal';

interface TwoFactorStatus {
  enabled: boolean;
  recoveryCodesLeft: number;
}

export function TwoFactorCard() {
  const [status, setStatus] = useState<TwoFactorStatus | null>(null);
  const [failed, setFailed] = useState(false);
  const [setupOpen, setSetupOpen] = useState(false);
  const [optionsOpen, setOptionsOpen] = useState(false);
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
    setOptionsOpen(false);
    setManageAction(null);
    load();
  };

  const title: ReactNode = (
    <span className="flex flex-wrap items-center gap-2">
      Verificación en dos pasos
      {status?.enabled && <Badge className="bg-emerald-600">Activada</Badge>}
    </span>
  );

  let description: ReactNode;
  if (status === null) {
    description = failed
      ? 'No pudimos comprobar el estado. Pulsa de nuevo para reintentar.'
      : 'Comprobando el estado de tu cuenta…';
  } else if (status.enabled) {
    description = (
      <>
        Tu cuenta pide un código de tu app autenticadora al entrar. Te quedan{' '}
        <span className="font-semibold text-foreground">
          {status.recoveryCodesLeft}{' '}
          {status.recoveryCodesLeft === 1 ? 'código de recuperación' : 'códigos de recuperación'}
        </span>
        .
      </>
    );
  } else {
    description =
      'Añade un segundo candado: al entrar pediremos un código de 6 dígitos de tu app autenticadora (Google Authenticator, Authy, Microsoft Authenticator…). Funciona sin conexiones ni credenciales externas.';
  }

  const open = () => {
    if (failed) {
      void load(); // el reintento también vive en el click del tile
      return;
    }
    if (status === null) return; // aún comprobando: nada que abrir
    if (status.enabled) setOptionsOpen(true);
    else setSetupOpen(true);
  };

  return (
    <>
      <ActionTile
        onClick={open}
        icon={<ShieldCheck className="size-5 text-sky-700" aria-hidden />}
        iconClass="bg-sky-100"
        title={title}
        description={description}
      />

      <TwoFactorSetupModal open={setupOpen} onOpenChange={setSetupOpen} onDone={refresh} />
      <TwoFactorOptionsModal
        open={optionsOpen}
        onOpenChange={setOptionsOpen}
        recoveryCodesLeft={status?.recoveryCodesLeft ?? 0}
        onAction={(action) => {
          setOptionsOpen(false);
          setManageAction(action);
        }}
      />
      <TwoFactorManageModal
        action={manageAction}
        onOpenChange={(openModal) => !openModal && setManageAction(null)}
        onDone={refresh}
      />
    </>
  );
}
