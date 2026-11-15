// Atarama Account — "Zona de peligro": la sección donde vive la única acción
// IRREVERSIBLE del panel — eliminar la propia cuenta y TODO su rastro (saldo,
// comprobantes con su foto, historial, sesiones, accesos de las apps hermanas
// y el usuario mismo). Por eso es la última pestaña, con estilo destructivo,
// doble confirmación (username + contraseña) y el step-up del 2FA.
'use client';

import { useEffect, useState } from 'react';
import { Loader2, TriangleAlert, Trash2 } from 'lucide-react';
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
import { StepUpField, useActorTwoFa } from './step-up-field';
import { useToast } from '@/hooks/use-toast';

const QUE_SE_BORRA = [
  'Tu perfil: username, contraseña y foto.',
  'Tu saldo de créditos y todo su libro: NO se reembolsa nada.',
  'Tus comprobantes de recarga externa, con la imagen incluida.',
  'Tu historial de actividad completo.',
  'Todas tus sesiones abiertas, en cualquier dispositivo.',
  'Tus accesos a las apps hermanas (se cerrarán al instante).',
];

interface DangerZoneViewProps {
  username: string;
}

export function DangerZoneView({ username }: DangerZoneViewProps) {
  const [open, setOpen] = useState(false);
  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Zona de peligro</h1>
        <p className="text-sm text-muted-foreground">
          Acciones irreversibles sobre tu cuenta. Lee dos veces antes de tocar.
        </p>
      </div>

      <div className="rounded-xl border border-destructive/30 bg-card p-6 shadow-sm">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10">
            <TriangleAlert className="size-4.5 text-destructive" aria-hidden />
          </span>
          <div>
            <h2 className="text-lg font-bold">Eliminar mi cuenta</h2>
            <p className="mt-1 text-sm text-muted-foreground">
              Borra TODO lo tuyo de Atarama Account y no hay vuelta atrás. Las apps hermanas
              pierden tu acceso al instante y tu username queda libre para que otra persona lo
              registre.
            </p>
          </div>
        </div>
        <ul className="mt-4 grid gap-1.5 text-sm text-muted-foreground">
          {QUE_SE_BORRA.map((line) => (
            <li key={line} className="flex gap-2">
              <Trash2 className="mt-0.5 size-3.5 shrink-0 text-destructive/70" aria-hidden />
              {line}
            </li>
          ))}
        </ul>
        <Button variant="destructive" className="mt-5" onClick={() => setOpen(true)}>
          <Trash2 className="size-4" aria-hidden />
          Eliminar mi cuenta
        </Button>
      </div>

      <DeleteAccountModal username={username} open={open} onOpenChange={setOpen} />
    </div>
  );
}

function DeleteAccountModal({
  username,
  open,
  onOpenChange,
}: DangerZoneViewProps & { open: boolean; onOpenChange: (open: boolean) => void }) {
  const [typed, setTyped] = useState('');
  const [password, setPassword] = useState('');
  const [code, setCode] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const twoFa = useActorTwoFa(open);
  const { toast } = useToast();

  // Al cerrar se olvida todo: nada sensible queda rondando la pantalla.
  useEffect(() => {
    if (!open) {
      setTyped('');
      setPassword('');
      setCode('');
    }
  }, [open]);

  const confirmed = typed.trim().toLowerCase() === username.toLowerCase();
  const codeOk = twoFa !== true || code.trim().length >= 6;
  const canSubmit = confirmed && password.length > 0 && codeOk && !submitting;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/profile/account', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          password,
          ...(twoFa === true && code.trim() ? { code: code.trim() } : {}),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({
          title: 'No se pudo eliminar la cuenta',
          description: data.error ?? 'Inténtalo de nuevo.',
          variant: 'destructive',
        });
        return;
      }
      // Todo el rastro ya no existe: a la portada, con la cookie limpia.
      window.location.href = '/';
    } catch {
      toast({
        title: 'Error de conexión',
        description: 'Tu cuenta NO fue eliminada. Inténtalo de nuevo.',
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
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-destructive/10">
              <Trash2 className="size-4.5 text-destructive" aria-hidden />
            </span>
            Eliminar la cuenta @{username}
          </DialogTitle>
          <DialogDescription>
            Se borra todo tu rastro de Atarama Account. Esta acción no se puede deshacer.
          </DialogDescription>
        </DialogHeader>
        <form onSubmit={submit} className="grid gap-4">
          <div className="space-y-1.5">
            <Label htmlFor="delete-confirm">
              Escribe tu username <strong>{username}</strong> para confirmar
            </Label>
            <Input
              id="delete-confirm"
              value={typed}
              onChange={(e) => setTyped(e.target.value)}
              autoComplete="off"
              maxLength={32}
              placeholder={username}
              className="text-center font-mono"
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="delete-password">Tu contraseña</Label>
            <Input
              id="delete-password"
              type="password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              autoComplete="current-password"
              maxLength={128}
            />
          </div>
          {twoFa === true && (
            <StepUpField
              id="stepup-delete"
              value={code}
              onChange={setCode}
              context="Para eliminar tu cuenta"
            />
          )}
          <Button type="submit" variant="destructive" className="w-full" disabled={!canSubmit}>
            {submitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Trash2 className="size-4" aria-hidden />
            )}
            {submitting ? 'Eliminando…' : 'Eliminar definitivamente'}
          </Button>
        </form>
      </DialogContent>
    </Dialog>
  );
}
