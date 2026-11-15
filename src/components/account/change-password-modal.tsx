// Atarama Account — modal "Cambiar contraseña": el mismo formulario y reglas
// que el registro (ManualPassword / GeneratedPassword + password-strength.ts),
// pero dentro de un Dialog para no ocupar la página de Seguridad.
'use client';

import { useEffect, useState } from 'react';
import { Eye, EyeOff, KeyRound, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GeneratedPassword } from '@/components/auth/generated-password';
import { ManualPassword } from '@/components/auth/manual-password';
import { StepUpField, useActorTwoFa } from './step-up-field';
import { failedRules } from '@/lib/auth/password-strength';
import { useToast } from '@/hooks/use-toast';

interface ChangePasswordModalProps {
  username: string;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}

type PasswordMode = 'auto' | 'manual';

const MODE_ACTIVE = 'bg-background text-foreground shadow-sm';
const MODE_IDLE = 'text-muted-foreground hover:text-foreground';

export function ChangePasswordModal({ username, open, onOpenChange }: ChangePasswordModalProps) {
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [mode, setMode] = useState<PasswordMode>('manual');
  const [submitting, setSubmitting] = useState(false);
  const [visible, setVisible] = useState(false);
  const [code, setCode] = useState(''); // step-up (solo si el actor tiene 2FA)
  const twoFa = useActorTwoFa(open);
  const { toast } = useToast();

  // Al cerrar se olvida todo: si se reabre, empieza limpio y la contraseña
  // actual escrita no queda rondando por la pantalla más de lo necesario.
  useEffect(() => {
    if (!open) {
      setCurrent('');
      setNext('');
      setMode('manual');
      setVisible(false);
      setCode('');
    }
  }, [open]);

  // Misma regla en cliente que en el servidor (password-strength.ts).
  const nextValid = next.length > 0 && failedRules(next, username).length === 0;
  const different = current.length > 0 && next.length > 0 && next !== current;
  // Con 2FA activa, el código es parte del envío (mínimo 6 caracteres).
  const codeOk = twoFa !== true || code.trim().length >= 6;
  const canSubmit = nextValid && different && codeOk && !submitting;

  const switchMode = (nextMode: PasswordMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setNext(''); // cada modo empieza limpio
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/change-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          currentPassword: current,
          newPassword: next,
          ...(twoFa === true && code.trim() ? { code: code.trim() } : {}),
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        toast({
          title: 'No se pudo cambiar la contraseña',
          description: data.error,
          variant: 'destructive',
        });
        return;
      }
      onOpenChange(false); // el useEffect deja el formulario limpio para la próxima
      toast({
        title: 'Contraseña actualizada',
        description: 'Se cerraron las sesiones en otros dispositivos.',
      });
    } catch {
      toast({
        title: 'Error de conexión',
        description: 'Inténtalo de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100">
              <KeyRound className="size-4.5 text-emerald-700" aria-hidden />
            </span>
            Cambiar contraseña
          </DialogTitle>
          <DialogDescription>
            Te pediremos la actual para comprobar que eres tú.
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          {/* Contraseña actual */}
          <div className="space-y-2">
            <Label htmlFor="current-password">Contraseña actual</Label>
            <div className="flex gap-2">
              <Input
                id="current-password"
                value={current}
                onChange={(e) => setCurrent(e.target.value)}
                type={visible ? 'text' : 'password'}
                autoComplete="current-password"
                maxLength={128}
                placeholder="La que usas hoy"
                required
              />
              <Button
                type="button"
                variant="outline"
                size="icon"
                onClick={() => setVisible((v) => !v)}
                aria-label={visible ? 'Ocultar contraseña actual' : 'Ver contraseña actual'}
              >
                {visible ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
              </Button>
            </div>
          </div>

          {/* Nueva contraseña: la escribo yo o la genera Atarama */}
          <div
            className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
            role="tablist"
            aria-label="Modo de la nueva contraseña"
          >
            <button
              type="button"
              onClick={() => switchMode('manual')}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                mode === 'manual' ? MODE_ACTIVE : MODE_IDLE
              }`}
            >
              La escribo yo
            </button>
            <button
              type="button"
              onClick={() => switchMode('auto')}
              className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                mode === 'auto' ? MODE_ACTIVE : MODE_IDLE
              }`}
            >
              La genera Atarama
            </button>
          </div>

          {mode === 'manual' ? (
            <ManualPassword
              value={next}
              onChange={setNext}
              username={username}
              id="new-password"
              label="Contraseña nueva"
            />
          ) : (
            <GeneratedPassword onChange={setNext} />
          )}

          {next.length > 0 && !different && (
            <p className="text-xs text-amber-600">
              La contraseña nueva debe ser distinta de la actual.
            </p>
          )}

          {/* Step-up: con 2FA activada, la contraseña sola no basta */}
          {twoFa === true && (
            <StepUpField
              id="stepup-password"
              value={code}
              onChange={setCode}
              context="Para cambiar tu contraseña"
            />
          )}

          <Button type="submit" className="w-full" disabled={!canSubmit}>
            {submitting ? <Loader2 className="size-4 animate-spin" /> : <KeyRound className="size-4" />}
            {submitting ? 'Guardando…' : 'Guardar contraseña nueva'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
