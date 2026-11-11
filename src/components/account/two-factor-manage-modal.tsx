// Atarama Account — modal de gestión del 2FA ya activado:
//   action='disable'    → contraseña + código y se apaga todo.
//   action='regenerate' → contraseña + código y entrega 10 códigos nuevos.
// Ambas acciones reautentican por contraseña (patrón de Google).
'use client';

import { useEffect, useState } from 'react';
import { Loader2, RefreshCw, ShieldOff } from 'lucide-react';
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

export type ManageAction = 'disable' | 'regenerate';

interface TwoFactorManageModalProps {
  action: ManageAction | null;
  onOpenChange: (open: boolean) => void;
  /** Al terminar cualquier acción la tarjeta recarga el estado. */
  onDone: () => void;
}

const COPY: Record<ManageAction, { title: string; description: string; button: string }> = {
  disable: {
    title: 'Desactivar verificación en dos pasos',
    description:
      'Tu cuenta volverá a protegerse solo con la contraseña. Escribe tu contraseña y un código de tu app (o de recuperación si la perdiste).',
    button: 'Desactivar',
  },
  regenerate: {
    title: 'Regenerar códigos de recuperación',
    description:
      'Se sustituyen los códigos actuales por 10 nuevos. Escribe tu contraseña y un código de tu app autenticadora.',
    button: 'Regenerar',
  },
};

export function TwoFactorManageModal({ action, onOpenChange, onDone }: TwoFactorManageModalProps) {
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [codes, setCodes] = useState<string[] | null>(null);
  const { toast } = useToast();

  const open = action !== null;

  // Cada apertura empieza limpia; al cerrar se olvida lo escrito.
  useEffect(() => {
    if (open) {
      setPassword('');
      setCode('');
      setCodes(null);
    }
  }, [open, action]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!action) return;
    setSubmitting(true);
    try {
      const res = await fetch(`/api/auth/2fa/${action}`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password, code }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          title: action === 'disable' ? 'No se pudo desactivar' : 'No se pudo regenerar',
          description: data.error,
          variant: 'destructive',
        });
        return;
      }
      if (action === 'regenerate') {
        setCodes(data.recoveryCodes); // paso final: mostrar los códigos nuevos
      } else {
        onOpenChange(false);
        onDone();
        toast({ title: 'Verificación en dos pasos desactivada' });
      }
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
        {action && (
          <>
            <DialogHeader>
              <DialogTitle className="flex items-center gap-2.5">
                <span
                  className={`flex size-9 shrink-0 items-center justify-center rounded-lg ${
                    action === 'disable' ? 'bg-red-100' : 'bg-sky-100'
                  }`}
                >
                  {action === 'disable' ? (
                    <ShieldOff className="size-4.5 text-red-700" aria-hidden />
                  ) : (
                    <RefreshCw className="size-4.5 text-sky-700" aria-hidden />
                  )}
                </span>
                {codes ? 'Códigos nuevos' : COPY[action].title}
              </DialogTitle>
              <DialogDescription>
                {codes
                  ? 'Los códigos anteriores ya no valen. Guarda los nuevos antes de continuar.'
                  : COPY[action].description}
              </DialogDescription>
            </DialogHeader>

            {codes ? (
              <div className="space-y-5">
                <RecoveryCodesGrid codes={codes} />
                <Button className="w-full" onClick={finish}>
                  Ya los guardé
                </Button>
              </div>
            ) : (
              <form onSubmit={submit} className="space-y-5">
                <div className="space-y-2">
                  <Label htmlFor="2fa-password">Contraseña</Label>
                  <Input
                    id="2fa-password"
                    type="password"
                    value={password}
                    onChange={(e) => setPassword(e.target.value)}
                    autoComplete="current-password"
                    maxLength={128}
                    required
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="2fa-manage-code">
                    {action === 'disable' ? 'Código de la app o de recuperación' : 'Código de la app'}
                  </Label>
                  <Input
                    id="2fa-manage-code"
                    value={code}
                    onChange={(e) => setCode(e.target.value.toUpperCase().replace(/\s/g, ''))}
                    className="font-mono"
                    placeholder={action === 'disable' ? '000000 ó XXXX-XXXX' : '000000'}
                    maxLength={16}
                    required
                  />
                </div>
                <Button
                  type="submit"
                  className="w-full"
                  variant={action === 'disable' ? 'destructive' : 'default'}
                  disabled={submitting || !password || !code}
                >
                  {submitting ? <Loader2 className="size-4 animate-spin" /> : null}
                  {submitting ? 'Procesando…' : COPY[action].button}
                </Button>
              </form>
            )}
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
