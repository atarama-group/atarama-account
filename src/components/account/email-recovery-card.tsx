// Atarama Account — tarjeta «Recuperación de cuenta» (Seguridad): el correo
// verificado es LA vía para recuperar la cuenta si se pierde la contraseña.
//
// Estados:
//   · sin correo y SIN opt-out → recordatorio ámbar (el que pidió producto):
//     «agrega tu correo… te ayudará a recuperar tu cuenta y recibir avisos»,
//     con el formulario inline para agregarlo y verificarlo con el código.
//   · sin correo PERO con la casilla «no recibir mensajes» marcada → no se
//     muestra nada: el usuario ya dijo que no quiere correos, no se insiste.
//   · con correo SIN verificar → se pide el código (o reenviarlo).
//   · con correo VERIFICADO → confirmación verde compacta.
'use client';

import { useEffect, useState } from 'react';
import { Loader2, MailCheck, MailWarning, ShieldQuestion } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useToast } from '@/hooks/use-toast';

type MeState = {
  email: string | null;
  emailVerifiedAt: string | null;
  emailOptOut: boolean;
};

export function EmailRecoveryCard() {
  const [me, setMe] = useState<MeState | null>(null);
  const [email, setEmail] = useState('');
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [stage, setStage] = useState<'add' | 'verify'>('add');
  const [error, setError] = useState('');
  const { toast } = useToast();

  useEffect(() => {
    fetch('/api/auth/me')
      .then((r) => (r.ok ? r.json() : null))
      .then((d) => {
        if (d) {
          setMe({ email: d.email ?? null, emailVerifiedAt: d.emailVerifiedAt ?? null, emailOptOut: !!d.emailOptOut });
          if (d.email && !d.emailVerifiedAt) setStage('verify');
        }
      })
      .catch(() => undefined);
  }, []);

  if (!me) return null;
  // Con la casilla «no recibir mensajes» marcada y sin correo: no insistimos.
  if (!me.email && me.emailOptOut) return null;

  const verified = !!me.email && !!me.emailVerifiedAt;

  const submitEmail = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/profile', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'No pudimos guardar el correo.');
        return;
      }
      setMe((m) => (m ? { ...m, email: data.user?.email ?? email, emailVerifiedAt: null } : m));
      setStage('verify');
      setCode('');
      toast({
        title: data.codeSent ? 'Código enviado' : 'Correo guardado',
        description: data.codeSent
          ? `Te enviamos un código de 6 dígitos a ${data.user?.email ?? email}.`
          : 'Guardamos tu correo, pero el envío no está disponible ahora: verifica más tarde.',
      });
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const submitCode = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const res = await fetch('/api/profile/email/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ code }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'El código no es correcto.');
        return;
      }
      setMe((m) => (m ? { ...m, emailVerifiedAt: new Date().toISOString() } : m));
      toast({ title: 'Correo verificado', description: 'La recuperación de tu cuenta ya está activa.' });
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  if (verified) {
    return (
      <div className="flex items-start gap-3 rounded-xl border border-emerald-200 bg-emerald-50 p-4">
        <MailCheck className="mt-0.5 size-5 shrink-0 text-emerald-700" aria-hidden />
        <div className="text-sm">
          <p className="font-medium text-emerald-900">Recuperación de cuenta activa</p>
          <p className="text-emerald-800/80">
            Si pierdes tu contraseña, te enviaremos un enlace de recuperación a{' '}
            <span className="font-semibold">{me.email}</span>.
          </p>
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-xl border border-amber-200 bg-amber-50 p-4">
      <div className="flex items-start gap-3">
        {me.email ? (
          <MailWarning className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden />
        ) : (
          <ShieldQuestion className="mt-0.5 size-5 shrink-0 text-amber-700" aria-hidden />
        )}
        <div className="w-full text-sm">
          <p className="font-medium text-amber-900">
            {me.email ? 'Tu correo aún no está verificado' : 'Agrega tu correo electrónico'}
          </p>
          <p className="mt-0.5 text-amber-900/80">
            {me.email
              ? 'Confirma el código que te enviamos para activar la recuperación de tu cuenta.'
              : 'Te ayudará a recuperar tu cuenta si pierdes la contraseña, a verificar tu identidad con el soporte y a recibir avisos importantes. Sin correo, la única vía de recuperación sería el soporte manual.'}
          </p>

          {stage === 'add' && (
            <form onSubmit={submitEmail} className="mt-3 flex flex-col gap-2 sm:flex-row">
              <Input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                placeholder="tu-correo@ejemplo.com"
                autoComplete="email"
                className="flex-1"
                aria-label="Correo electrónico"
                required
              />
              <Button type="submit" variant="secondary" disabled={busy} className="shrink-0">
                {busy ? <Loader2 className="size-4 animate-spin" /> : <MailCheck className="size-4" />}
                Agregar y verificar
              </Button>
            </form>
          )}

          {stage === 'verify' && (
            <form onSubmit={submitCode} className="mt-3 space-y-2">
              <p className="text-amber-900/80">
                Te enviamos un código de 6 dígitos a <span className="font-semibold">{me.email}</span>.
              </p>
              <div className="flex flex-col gap-2 sm:flex-row">
                <Input
                  value={code}
                  onChange={(e) => setCode(e.target.value.replace(/\D/g, '').slice(0, 6))}
                  inputMode="numeric"
                  placeholder="000000"
                  className="text-center font-mono tracking-[0.3em] sm:max-w-40"
                  aria-label="Código de verificación"
                  required
                />
                <Button type="submit" variant="secondary" disabled={busy || code.length !== 6} className="shrink-0">
                  {busy ? <Loader2 className="size-4 animate-spin" /> : <MailCheck className="size-4" />}
                  Confirmar
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  disabled={busy}
                  className="shrink-0 text-amber-900/70"
                  onClick={() => {
                    setStage('add');
                    setCode('');
                  }}
                >
                  Cambiar correo
                </Button>
              </div>
            </form>
          )}

          {error && <p className="mt-2 text-sm text-destructive">{error}</p>}
        </div>
      </div>
    </div>
  );
}
