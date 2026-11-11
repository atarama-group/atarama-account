// Atarama Account — modal de activación del 2FA en dos pasos:
//   Paso 1: escanea el QR (o copia el secreto) y confirma un código de 6 dígitos.
//   Paso 2: muestra los 10 códigos de recuperación UNA sola vez.
'use client';

import { useCallback, useEffect, useState } from 'react';
import QRCode from 'react-qr-code';
import { Loader2, ShieldCheck } from 'lucide-react';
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
import { RecoveryCodesGrid } from './recovery-codes-grid';
import { useToast } from '@/hooks/use-toast';

interface TwoFactorSetupModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Al terminar (activada + códigos mostrados) la tarjeta recarga el estado. */
  onDone: () => void;
}

type Step = 'qr' | 'codes';

export function TwoFactorSetupModal({ open, onOpenChange, onDone }: TwoFactorSetupModalProps) {
  const [step, setStep] = useState<Step>('qr');
  const [otpauthUri, setOtpauthUri] = useState('');
  const [secret, setSecret] = useState('');
  const [loading, setLoading] = useState(false);
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [codes, setCodes] = useState<string[]>([]);
  const { toast } = useToast();

  // Cada apertura empieza de cero: se pide un secreto nuevo y nada queda colgado.
  const start = useCallback(async () => {
    setStep('qr');
    setOtpauthUri('');
    setSecret('');
    setCode('');
    setCodes([]);
    setLoading(true);
    try {
      const res = await fetch('/api/auth/2fa/setup', { method: 'POST' });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setOtpauthUri(data.otpauthUri);
      setSecret(data.secret);
    } catch (error) {
      toast({
        title: 'No se pudo preparar el alta',
        description: error instanceof Error ? error.message : 'Inténtalo de nuevo.',
        variant: 'destructive',
      });
      onOpenChange(false);
    } finally {
      setLoading(false);
    }
  }, [onOpenChange, toast]);

  useEffect(() => {
    if (open) start();
  }, [open, start]);

  const confirm = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/2fa/enable', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'No se pudo activar', description: data.error, variant: 'destructive' });
        return;
      }
      setCodes(data.recoveryCodes);
      setStep('codes');
    } catch {
      toast({ title: 'Error de conexión', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const finish = () => {
    onOpenChange(false);
    onDone();
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-100">
              <ShieldCheck className="size-4.5 text-sky-700" aria-hidden />
            </span>
            {step === 'qr' ? 'Activar verificación en dos pasos' : 'Códigos de recuperación'}
          </DialogTitle>
          <DialogDescription>
            {step === 'qr'
              ? 'Paso 1 de 2: escanea el código con tu app autenticadora y confirma un código de 6 dígitos.'
              : 'Paso 2 de 2: guarda los códigos de recuperación antes de continuar.'}
          </DialogDescription>
        </DialogHeader>

        {step === 'qr' ? (
          loading || !otpauthUri ? (
            <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Generando tu secreto…
            </div>
          ) : (
            <form onSubmit={confirm} className="space-y-5">
              <div className="flex flex-col items-center gap-3">
                <div className="rounded-lg border bg-white p-3">
                  <QRCode value={otpauthUri} size={176} />
                </div>
                <p className="text-xs text-muted-foreground">
                  ¿Sin cámara? Escribe este secreto a mano en la app:
                </p>
                <code className="break-all rounded-md bg-muted px-2 py-1 text-center font-mono text-xs">
                  {secret}
                </code>
              </div>
              <div className="space-y-2">
                <Label htmlFor="2fa-code">Código de 6 dígitos</Label>
                <Input
                  id="2fa-code"
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  autoComplete="one-time-code"
                  placeholder="000000"
                  className="text-center font-mono text-lg tracking-[0.4em]"
                  required
                />
              </div>
              <Button type="submit" className="w-full" disabled={code.length !== 6 || submitting}>
                {submitting ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
                {submitting ? 'Comprobando…' : 'Confirmar y activar'}
              </Button>
            </form>
          )
        ) : (
          <div className="space-y-5">
            <RecoveryCodesGrid codes={codes} />
            <Button className="w-full" onClick={finish}>
              Ya los guardé
            </Button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
