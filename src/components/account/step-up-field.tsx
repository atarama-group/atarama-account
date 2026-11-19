// Atarama Account — confirmación SENSIBLE con el segundo factor (step-up).
//
// Las acciones que merecen 2FA (docs/2fa-acciones-sensibles.md) muestran este
// campo cuando la cuenta del actor la tiene activada: los 6 dígitos de la app
// autenticadora o un código de recuperación (para quien perdió la llave). Si
// la cuenta NO tiene 2FA, el campo no aparece y el servidor tampoco lo pide:
// una sola fuente de verdad (verifyStepUp en la ruta).
//
// useActorTwoFa consulta el estado real al abrir el modal (no el de una
// caché: activar el 2FA y volver a abrir el modal debe reflejarlo al instante).
'use client';

import { useEffect, useState } from 'react';
import { ShieldCheck } from 'lucide-react';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

/** ¿El ACTOR (la sesión) tiene 2FA? null = todavía consultando. */
export function useActorTwoFa(open: boolean): boolean | null {
  const [enabled, setEnabled] = useState<boolean | null>(null);
  useEffect(() => {
    if (!open) return;
    let live = true;
    fetch('/api/auth/2fa/status')
      .then((r) => (r.ok ? r.json() : null))
      .then((d: { enabled?: boolean } | null) => {
        if (live && d) setEnabled(Boolean(d.enabled));
      })
      .catch(() => {});
    return () => {
      live = false;
    };
  }, [open]);
  return enabled;
}

interface StepUpFieldProps {
  id: string;
  value: string;
  onChange: (value: string) => void;
  /** Descripción propia del contexto (p. ej. «para cerrar las demás sesiones»). */
  context?: string;
}

export function StepUpField({ id, value, onChange, context }: StepUpFieldProps) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id} className="flex items-center gap-1.5">
        <ShieldCheck className="size-3.5 text-sky-700" aria-hidden />
        Código de verificación en dos pasos
      </Label>
      <Input
        id={id}
        value={value}
        onChange={(e) =>
          onChange(e.target.value.toUpperCase().replace(/[^A-Z0-9-]/g, '').slice(0, 24))
        }
        // Numérico mientras se teclean los 6 dígitos del TOTP (el caso común);
        // si entra en modo código de recuperación (letras/guion), teclado completo.
        inputMode={/^[0-9]*$/.test(value) && value.length <= 6 ? 'numeric' : 'text'}
        autoComplete="one-time-code"
        placeholder="123456 o XXXX-XXXX"
        className="text-center font-mono tracking-widest"
        maxLength={24}
        required
      />
      <p className="text-xs text-muted-foreground">
        {context ? `${context}: ` : ''}los 6 dígitos de tu app autenticadora o un código de
        recuperación.
      </p>
    </div>
  );
}
