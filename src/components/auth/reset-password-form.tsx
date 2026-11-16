// Atarama Account — formulario de la página /recuperar: canjea el token del
// enlace por una contraseña nueva (POST /api/auth/reset-password). Estados:
// sin token en la URL (aviso claro), token consumido/expirado (aviso + salida
// al login), éxito (confirmación y enlace para entrar con la nueva).
'use client';

import { useState } from 'react';
import { Loader2, ShieldCheck } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

export function ResetPasswordForm({ token }: { token: string }) {
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState('');
  const [done, setDone] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (password !== confirm) {
      setError('Las dos contraseñas no coinciden.');
      return;
    }
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ token, newPassword: password }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'El enlace no es válido o ya expiró.');
        return;
      }
      setDone(true);
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setSubmitting(false);
    }
  };

  if (!token) {
    return (
      <div className="space-y-4 text-sm text-muted-foreground">
        <p>
          Este enlace llegó incompleto. Abre el correo de recuperación de nuevo y pulsa el botón
          completo, o pide otro desde el login («¿Olvidaste tu contraseña?»).
        </p>
        <Button asChild variant="secondary" className="w-full">
          <a href="/">Volver al inicio de sesión</a>
        </Button>
      </div>
    );
  }

  if (done) {
    return (
      <div className="space-y-4 text-sm">
        <p className="flex items-start gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-emerald-800">
          <ShieldCheck className="mt-0.5 size-4 shrink-0" aria-hidden />
          <span>
            <strong>¡Listo!</strong> Tu contraseña cambió y cerramos todas las sesiones de tu
            cuenta. Ya puedes entrar con la nueva.
          </span>
        </p>
        <Button asChild className="w-full">
          <a href="/">Entrar con la nueva contraseña</a>
        </Button>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="space-y-4">
      <div className="space-y-2">
        <Label htmlFor="reset-pass">Contraseña nueva</Label>
        <Input
          id="reset-pass"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          autoComplete="new-password"
          required
        />
        <p className="text-xs text-muted-foreground">
          Mínimo 12 caracteres, con mayúscula, minúscula, número y símbolo.
        </p>
      </div>
      <div className="space-y-2">
        <Label htmlFor="reset-pass2">Repite la contraseña</Label>
        <Input
          id="reset-pass2"
          type="password"
          value={confirm}
          onChange={(e) => setConfirm(e.target.value)}
          autoComplete="new-password"
          required
        />
      </div>
      {error && <p className="text-sm text-destructive">{error}</p>}
      <Button type="submit" className="w-full" disabled={submitting}>
        {submitting ? <Loader2 className="size-4 animate-spin" /> : <ShieldCheck className="size-4" />}
        {submitting ? 'Guardando…' : 'Guardar contraseña'}
      </Button>
      <p className="text-xs text-muted-foreground">
        Al guardar, cerramos todas las sesiones abiertas de tu cuenta (en cualquier dispositivo).
      </p>
    </form>
  );
}
