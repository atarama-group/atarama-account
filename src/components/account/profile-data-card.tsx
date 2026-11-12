// Atarama Account — tarjeta "Datos de la cuenta" del Resumen: el usuario
// edita su correo y su cargo visibles. Las reglas de forma se comparten con
// el servidor (validation.ts); la unicidad del correo la decide el servidor
// (consulta + índice único) y sus errores llegan por campo.
'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save, UserRoundCog } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';

interface ProfileDataCardProps {
  email: string | null;
  cargo: string | null;
  /** Recarga los datos del servidor tras guardar (router.refresh). */
  onSaved: () => void;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

export function ProfileDataCard({ email, cargo, onSaved }: ProfileDataCardProps) {
  const [emailValue, setEmailValue] = useState('');
  const [cargoValue, setCargoValue] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [fieldError, setFieldError] = useState<{ email?: string; cargo?: string } | null>(null);
  const { toast } = useToast();

  // Precarga los valores actuales y se resincroniza tras cada guardado.
  useEffect(() => {
    setEmailValue(email ?? '');
    setCargoValue(cargo ?? '');
  }, [email, cargo]);

  const emailTrim = emailValue.trim();
  const cargoTrim = cargoValue.trim();
  const emailValid = emailTrim === '' || EMAIL_RE.test(emailTrim);
  const dirty = emailTrim !== (email ?? '') || cargoTrim !== (cargo ?? '');
  const canSubmit = dirty && emailValid && cargoTrim.length <= 80 && !submitting;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    setFieldError(null);
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email: emailTrim, cargo: cargoTrim }),
      });
      const result = await res.json();
      if (!res.ok) {
        if (result.field === 'email') setFieldError({ email: result.error });
        else if (result.field === 'cargo') setFieldError({ cargo: result.error });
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

        <div className="space-y-2">
          <Label htmlFor="profile-cargo">Cargo</Label>
          <Input
            id="profile-cargo"
            value={cargoValue}
            onChange={(e) => setCargoValue(e.target.value)}
            maxLength={80}
            placeholder="Soporte técnico, Gerencia, Ventas…"
            autoComplete="off"
          />
          <p className="text-xs text-muted-foreground">
            Opcional: hasta 80 caracteres. Vacío = sin cargo.
          </p>
          {fieldError?.cargo && (
            <p className="text-xs font-medium text-destructive">{fieldError.cargo}</p>
          )}
        </div>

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
