// Atarama Account — formulario de registro (solo username: la contraseña la creamos nosotros)
'use client';

import { useState } from 'react';
import { Loader2, UserPlus } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GeneratedPassword } from './generated-password';
import { useToast } from '@/hooks/use-toast';

interface RegisterFormProps {
  onSuccess: (username: string) => void;
}

export function RegisterForm({ onSuccess }: RegisterFormProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const { toast } = useToast();

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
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
      <p className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">
        No inventes contraseñas: <strong>te la creamos nosotros</strong>, fuerte y única.
        Cópiala y guárdala en un lugar seguro.
      </p>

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

      <GeneratedPassword onChange={setPassword} />

      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? <Loader2 className="size-4 animate-spin" /> : <UserPlus className="size-4" />}
        {submitting ? 'Creando…' : 'Crear cuenta'}
      </Button>
    </form>
  );
}
