// Atarama Account — modal de opciones del 2FA ya activado: se abre al pulsar
// la tarjeta y ofrece regenerar códigos o desactivar; cada opción abre su
// modal de acción con reautenticación por contraseña (patrón de Google).
'use client';

import { ChevronRight, RefreshCw, ShieldCheck, ShieldOff } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import type { ManageAction } from './two-factor-manage-modal';

interface TwoFactorOptionsModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  recoveryCodesLeft: number;
  /** Elige una opción: este modal se cierra y el padre abre el de acción. */
  onAction: (action: ManageAction) => void;
}

export function TwoFactorOptionsModal({
  open,
  onOpenChange,
  recoveryCodesLeft,
  onAction,
}: TwoFactorOptionsModalProps) {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-100">
              <ShieldCheck className="size-4.5 text-sky-700" aria-hidden />
            </span>
            Verificación en dos pasos
          </DialogTitle>
          <DialogDescription>
            Tu cuenta pide un código de tu app autenticadora al entrar. ¿Qué quieres hacer?
          </DialogDescription>
        </DialogHeader>

        <div className="space-y-2">
          <Button
            variant="outline"
            className="h-auto w-full justify-between py-3.5"
            onClick={() => onAction('regenerate')}
          >
            <span className="flex min-w-0 items-center gap-3 text-left">
              <RefreshCw className="size-4 shrink-0 text-sky-700" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">Regenerar códigos de recuperación</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  Te quedan {recoveryCodesLeft}. Se sustituyen por 10 nuevos de un solo uso.
                </span>
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Button>

          <Button
            variant="outline"
            className="h-auto w-full justify-between py-3.5 hover:bg-red-50 hover:text-red-700"
            onClick={() => onAction('disable')}
          >
            <span className="flex min-w-0 items-center gap-3 text-left">
              <ShieldOff className="size-4 shrink-0 text-red-600" aria-hidden />
              <span className="min-w-0">
                <span className="block text-sm font-semibold">Desactivar</span>
                <span className="block text-xs font-normal text-muted-foreground">
                  Tu cuenta volverá a protegerse solo con la contraseña.
                </span>
              </span>
            </span>
            <ChevronRight className="size-4 shrink-0 text-muted-foreground" aria-hidden />
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}
