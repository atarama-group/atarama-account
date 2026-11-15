// Atarama Account — tarjeta "Datos de la cuenta" del Perfil: el usuario
// edita su correo visible. Las reglas de forma se comparten con el servidor
// (validation.ts); la unicidad del correo la decide el servidor (consulta +
// índice único) y sus errores llegan por campo. El rol NO se toca aquí: lo
// asigna el staff desde Admin · Usuarios.
'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save, UserRoundCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { StepUpField, useActorTwoFa } from './step-up-field';
import { useToast } from '@/hooks/use-toast';

interface ProfileDataCardProps {
  email: string | null;
  /** Recarga los datos del servidor tras guardar (router.refresh). */
  onSaved: () => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ProfileDataCard({ email, onSaved }: ProfileDataCardProps) {
  const [emailValue, setEmailValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<{ email?: string } | null>(null);
  const [code, setCode] = useState(''); // step-up (solo si el actor tiene 2FA)
  const twoFa = useActorTwoFa(true); // tarjeta siempre visible
  const { toast } = useToast();

  // Precarga los valores actuales y se resincroniza tras cada guardado.
  useEffect(() => {
    setEmailValue(email ?? '');
  }, [email]);

  const emailTrim = emailValue.trim();
  const emailValid = emailTrim === '' || EMAIL_RE.test(emailTrim);
  const dirty = emailTrim !== (email ?? '');
  const codeOk = twoFa !== true || code.trim().length >= 6;
  const canSubmit = dirty && emailValid && codeOk && !submitting;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFieldError(null);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          email: emailTrim,
          ...(twoFa === true && code.trim() ? { code: code.trim() } : {}),
        }),
      });
      const result = await res.json();
      if (!res.ok) {
        if (result.field === 'email') setFieldError({ email: result.error });
        toast({
          title: 'No se pudieron guardar los datos',
          description: result.error,
          variant: 'destructive',
        });
        return;
      }
      onSaved(); // router.refresh: la tarjeta y la identidad se repintan
      toast({ title: 'Datos actualizados', description: 'Ya se ven en tu perfil.' });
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
    <div className="flex flex-col rounded-xl border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100">
          <UserRoundCog className="size-4.5 text-indigo-700" aria-hidden />
        </span>
        <div>
          <h2 className="text-lg font-bold">Datos de la cuenta</h2>
          <p className="text-xs text-muted-foreground">Lo que se muestra en tu perfil.</p>
        </div>
      </div>

      <form onSubmit={submit} className="mt-5 flex flex-1 flex-col gap-4">
        <div className="space-y-2">
          <Label htmlFor="profile-email">Correo</Label>
          <Input
            id="profile-email"
            value={emailValue}
            onChange={(e) => setEmailValue(e.target.value)}
            type="email"
            maxLength={254}
            placeholder="tu@correo.com"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Opcional y único: no puede coincidir con otra cuenta. Vacío = sin correo.
          </p>
          {fieldError?.email && (
            <p className="text-xs font-medium text-destructive">{fieldError.email}</p>
          )}
        </div>

        {/* Step-up: el correo ancla identidad y recuperación — con 2FA, código */}
        {twoFa === true && (
          <StepUpField
            id="stepup-profile"
            value={code}
            onChange={setCode}
            context="Para cambiar el correo de la cuenta"
          />
        )}

        <Button type="submit" className="mt-auto w-full" disabled={!canSubmit}>
          {submitting ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Save className="size-4" aria-hidden />
          )}
          {submitting ? 'Guardando…' : 'Guardar datos'}
        </Button>
      </form>
    </div>
  );
}
