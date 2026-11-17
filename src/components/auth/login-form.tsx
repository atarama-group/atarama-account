// Atarama Account — formulario de acceso (username + contraseña).
// Si la cuenta tiene 2FA, tras validar las credenciales aparece el segundo
// paso: código de la app autenticadora o un código de recuperación.
'use client';

import { useEffect, useState } from 'react';
import { ArrowLeft, KeySquare, Loader2, LogIn } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';

interface LoginFormProps {
  onSuccess: (username: string) => void;
}

export function LoginForm({ onSuccess }: LoginFormProps) {
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [challenge, setChallenge] = useState<string | null>(null); // paso 2 activo
  const [code, setCode] = useState('');
  const [recoveryMode, setRecoveryMode] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  // «¿Olvidaste tu contraseña?»: mini-flujo embebido en el mismo modal. La
  // respuesta del endpoint es genérica (no delata si la cuenta tiene correo).
  const [forgotOpen, setForgotOpen] = useState(false);
  const [forgotIdentifier, setForgotIdentifier] = useState('');
  const [forgotMsg, setForgotMsg] = useState('');
  const [forgotBusy, setForgotBusy] = useState(false);
  const { toast } = useToast();

  // Al salir del paso 2 (o reentrar) se limpia el código escrito.
  useEffect(() => {
    setCode('');
    setRecoveryMode(false);
  }, [challenge]);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password }),
      });
      const data = await res.json();

      if (!res.ok) {
        toast({ title: 'No pudimos entrar', description: data.error, variant: 'destructive' });
        return;
      }
      if (data.twoFactorRequired) {
        setChallenge(data.challenge);
        return;
      }
      onSuccess(data.username);
    } catch {
      toast({ title: 'Error de conexión', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const verify = async (event: React.FormEvent) => {
    event.preventDefault();
    setSubmitting(true);
    try {
      const res = await fetch('/api/auth/2fa/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(
          recoveryMode
            ? { challenge, recoveryCode: code }
            : { challenge, code },
        ),
      });
      const data = await res.json();

      if (!res.ok) {
        toast({ title: 'Código no válido', description: data.error, variant: 'destructive' });
        return;
      }
      onSuccess(data.username);
    } catch {
      toast({ title: 'Error de conexión', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setSubmitting(false);
    }
  };

  const sendForgot = async (event: React.FormEvent) => {
    event.preventDefault();
    setForgotBusy(true);
    try {
      const res = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ identifier: forgotIdentifier }),
      });
      const data = await res.json();
      setForgotMsg(data.message ?? data.error ?? 'Si tu cuenta tiene un correo verificado, te enviamos un enlace.');
    } catch {
      setForgotMsg('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setForgotBusy(false);
    }
  };

  if (challenge) {
    return (
      <form onSubmit={verify} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="login-2fa">
            {recoveryMode ? 'Código de recuperación' : 'Código de verificación'}
          </Label>
          <Input
            id="login-2fa"
            value={code}
            onChange={(e) =>
              setCode(
                recoveryMode
                  ? e.target.value.toUpperCase().replace(/\s/g, '').slice(0, 16)
                  : e.target.value.replace(/\D/g, '').slice(0, 6),
              )
            }
            inputMode={recoveryMode ? 'text' : 'numeric'}
            autoComplete="one-time-code"
            placeholder={recoveryMode ? 'XXXX-XXXX' : '000000'}
            className="text-center font-mono text-lg tracking-[0.3em]"
            required
          />
          <p className="text-xs text-muted-foreground">
            Introduce el código de 6 dígitos de tu app autenticadora para{' '}
            <span className="font-semibold">{username}</span>.
          </p>
        </div>
        <Button type="submit" className="w-full" disabled={submitting || !code}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : <KeySquare className="size-4" />}
          {submitting ? 'Comprobando…' : 'Verificar y entrar'}
        </Button>
        <div className="flex items-center justify-between text-sm">
          <button
            type="button"
            className="text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => setRecoveryMode((v) => !v)}
          >
            {recoveryMode ? 'Usar código de la app' : 'No tienes la app? Usa un código de recuperación'}
          </button>
          <button
            type="button"
            className="flex items-center gap-1 text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => setChallenge(null)}
          >
            <ArrowLeft className="size-3.5" aria-hidden />
            Volver
          </button>
        </div>
      </form>
    );
  }

  // El mini-form de olvido es un <form> HERMANO, no anidado: los formularios
  // anidados son HTML inválido y el navegador puede enviar el form EXTERNO
  // (submit nativo + recarga) aunque React monte el interno. Estructura:
  // <div> <form login/> … <form olvido/> </div>.
  return (
    <div className="space-y-4">
      <form onSubmit={submit} className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="login-username">Username</Label>
          <Input
            id="login-username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            placeholder="tu-usuario"
            autoComplete="username"
            required
          />
        </div>
        <div className="space-y-2">
          <Label htmlFor="login-password">Contraseña</Label>
          <Input
            id="login-password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            placeholder="La que te creamos al registrarte"
            autoComplete="current-password"
            required
          />
        </div>
        <Button type="submit" className="w-full" disabled={submitting}>
          {submitting ? <Loader2 className="size-4 animate-spin" /> : <LogIn className="size-4" />}
          {submitting ? 'Entrando…' : 'Entrar'}
        </Button>
        <div className="text-center">
          <button
            type="button"
            className="text-sm text-muted-foreground underline underline-offset-2 hover:text-foreground"
            onClick={() => {
              setForgotOpen((v) => !v);
              setForgotMsg('');
            }}
          >
            ¿Olvidaste tu contraseña?
          </button>
        </div>
      </form>
      {forgotOpen && (
        <div className="rounded-lg border bg-muted/40 p-3 space-y-2">
          {forgotMsg ? (
            <p className="text-sm text-muted-foreground">{forgotMsg}</p>
          ) : (
            <form onSubmit={sendForgot} className="space-y-2">
              <p className="text-sm text-muted-foreground">
                Escribe tu usuario o tu correo verificado y te enviamos un enlace para crear una
                contraseña nueva. Solo las cuentas con correo verificado pueden recuperarlo así.
              </p>
              <Label htmlFor="forgot-identifier">Usuario o correo</Label>
              <Input
                id="forgot-identifier"
                value={forgotIdentifier}
                onChange={(e) => setForgotIdentifier(e.target.value)}
                placeholder="tu-usuario o tu-correo@ejemplo.com"
                autoComplete="username"
                required
              />
              <Button type="submit" variant="secondary" className="w-full" disabled={forgotBusy}>
                {forgotBusy ? <Loader2 className="size-4 animate-spin" /> : <KeySquare className="size-4" />}
                {forgotBusy ? 'Enviando…' : 'Enviarme el enlace'}
              </Button>
            </form>
          )}
        </div>
      )}
    </div>
  );
}
