// Atarama Account — formulario de registro (contraseña generada o escrita por el usuario)
'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Loader2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GeneratedPassword } from './generated-password';
import { ManualPassword } from './manual-password';
import { failedRules } from '@/lib/auth/password-strength';
import { useToast } from '@/hooks/use-toast';

interface RegisterFormProps {
  onSuccess: (username: string) => void;
}

type PasswordMode = 'auto' | 'manual';

const MODE_ACTIVE = 'bg-background text-foreground shadow-sm';
const MODE_IDLE = 'text-muted-foreground hover:text-foreground';

export function RegisterForm({ onSuccess }: RegisterFormProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [acepta, setAcepta] = useState(false);
  const [mode, setMode] = useState<PasswordMode>('auto');
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  // Misma regla en cliente que en el servidor (password-strength.ts).
  const passwordValid = password.length > 0 && failedRules(password, username.trim()).length === 0;

  const switchMode = (next: PasswordMode) => {
    if (next === mode) return;
    setMode(next);
    setPassword(''); // cada modo empieza limpio
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, acepta_terminos: true }),
      });
      const data = await res.json();

      if (!res.ok) {
        toast({ title: 'No se pudo crear la cuenta', description: data.error, variant: 'destructive' });
        return;
      }
      onSuccess(data.username);
    } catch {
      toast({ title: 'Error de conexión', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <form onSubmit={submit} className="space-y-5">
      <div
        className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
        role="tablist"
        aria-label="Modo de contraseña"
      >
        <button
          type="button"
          onClick={() => switchMode('auto')}
          className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
            mode === 'auto' ? MODE_ACTIVE : MODE_IDLE
          }`}
        >
          La genera Atarama
        </button>
        <button
          type="button"
          onClick={() => switchMode('manual')}
          className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
            mode === 'manual' ? MODE_ACTIVE : MODE_IDLE
          }`}
        >
          La escribo yo
        </button>
      </div>

      {mode === 'auto' ? (
        <>
          <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
            No inventes contraseñas: <strong>te la creamos nosotros</strong>, fuerte y única.
            Cópiala y guárdala en un lugar seguro.
          </p>
          <GeneratedPassword onChange={setPassword} />
        </>
      ) : (
        <>
          <p className="rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-800">
            Tu contraseña será <strong>solo tuya</strong>: cumple las reglas y guárdala en un
            gestor de contraseñas.
          </p>
          <ManualPassword value={password} onChange={setPassword} username={username.trim()} />
        </>
      )}

      <div className="space-y-2">
        <Label htmlFor="register-username">Username</Label>
        <Input
          id="register-username"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          placeholder="tu-usuario"
          autoComplete="username"
          minLength={3}
          maxLength={32}
          required
        />
        <p className="text-xs text-muted-foreground">3-32 caracteres. Letras, números, . _ -</p>
      </div>

      {/* Consentimiento (Ley N.º 29733): la casilla es obligatoria y queda
          sellada con fecha y versión en la cuenta (visible en el export ZIP).
          Los enlaces van fuera del <label>: abrir un documento no marca la
          casilla. */}
      <div className="flex items-start gap-2.5 rounded-lg border bg-muted/30 p-3">
        <input
          id="register-acepta"
          type="checkbox"
          checked={acepta}
          onChange={(e) => setAcepta(e.target.checked)}
          className="mt-0.5 size-4 shrink-0 accent-emerald-600"
          required
        />
        <div className="text-sm leading-relaxed text-muted-foreground">
          <label htmlFor="register-acepta">He leído y acepto los</label>{' '}
          <Link
            href="/legal"
            target="_blank"
            className="font-medium text-foreground underline underline-offset-2 hover:text-emerald-700"
          >
            Términos y aviso legal
          </Link>{' '}
          y la{' '}
          <Link
            href="/privacidad"
            target="_blank"
            className="font-medium text-foreground underline underline-offset-2 hover:text-emerald-700"
          >
            Política de privacidad
          </Link>
          , y declaro ser mayor de 14 años.
        </div>
      </div>

      <Button type="submit" className="w-full" disabled={submitting || !passwordValid || !acepta}>
        {submitting ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
        {submitting ? 'Creando…' : 'Crear cuenta'}
      </Button>
    </form>
  );
}
