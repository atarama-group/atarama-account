// /autorizar (cliente) — la decisión del usuario: AUTORIZAR o CANCELAR.
// Al autorizar, POSTea a /api/oidc/authorize (el servidor revalida todo y
// crea el código) y navega a la URL de retorno de la app con ?code=…&state=…
// Nada sensible se decide aquí: la pantalla solo presenta lo que se comparte.
'use client';

import { useState } from 'react';
import { Loader2, ShieldCheck, XCircle } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';

export interface AutorizarData {
  appName: string;
  username: string;
  redirectUri: string;
  scope: string;
  state: string;
  nonce: string;
  codeChallenge: string;
}

export function AutorizarClient({ data, error }: { data: AutorizarData | null; error: string | null }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState<string | null>(null);

  if (!data) {
    return (
      <main className="flex min-h-dvh items-center justify-center p-4">
        <div className="w-full max-w-md rounded-xl border bg-card p-6 text-center">
          <XCircle className="mx-auto size-10 text-destructive" aria-hidden />
          <h1 className="mt-3 text-lg font-semibold">No se puede autorizar</h1>
          <p className="mt-1 text-sm text-muted-foreground">{error ?? 'Petición inválida.'}</p>
        </div>
      </main>
    );
  }

  const authorize = async () => {
    setBusy(true);
    setFailed(null);
    try {
      const res = await fetch('/api/oidc/authorize', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clientId: new URLSearchParams(window.location.search).get('client_id'),
          redirectUri: data.redirectUri,
          scope: data.scope,
          state: data.state,
          nonce: data.nonce,
          codeChallenge: data.codeChallenge,
        }),
      });
      const body = (await res.json().catch(() => ({}))) as { redirect?: string; error?: string };
      if (!res.ok || !body.redirect) {
        setFailed(body.error ?? 'No se pudo autorizar. Vuelve a intentarlo desde la app.');
        return;
      }
      window.location.href = body.redirect; // de vuelta a la app con el código
    } catch {
      setFailed('No se pudo autorizar. Vuelve a intentarlo desde la app.');
    } finally {
      setBusy(false);
    }
  };

  const cancel = () => {
    // Sin código no hay retorno útil: mandar a la app sin ?code=…
    window.location.href = data.redirectUri;
  };

  const shortRedirect = (() => {
    try {
      return new URL(data.redirectUri).host;
    } catch {
      return data.redirectUri;
    }
  })();

  return (
    <main className="flex min-h-dvh items-center justify-center p-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-6">
        <div className="text-center">
          <span className="mx-auto flex size-12 items-center justify-center rounded-full bg-emerald-100">
            <ShieldCheck className="size-6 text-emerald-700" aria-hidden />
          </span>
          <h1 className="mt-3 text-lg font-semibold">Entrar en «{data.appName}»</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Usarás tu cuenta de Atarama Account (<strong>{data.username}</strong>) para iniciar
            sesión en <span className="font-mono text-xs">{shortRedirect}</span>.
          </p>
        </div>

        <div className="mt-5">
          <p className="mb-2 text-sm text-muted-foreground">
            La aplicación recibirá estos datos de tu cuenta:
          </p>
          <div className="flex flex-wrap gap-2">
            <Badge variant="outline">Tu identificador</Badge>
            <Badge variant="outline">Tu nombre</Badge>
            <Badge variant="outline">Tu imagen</Badge>
            <Badge variant="outline">Tu rol</Badge>
          </div>
        </div>

        <p className="mt-4 rounded-lg border border-dashed p-3 text-xs text-muted-foreground">
          No se comparte tu contraseña ni tu correo. El acceso se retira revocando la app desde
          Admin · Aplicaciones: sus claves y tokens mueren al instante.
        </p>

        {failed && (
          <p className="mt-4 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {failed}
          </p>
        )}

        <div className="mt-5 flex gap-2">
          <Button className="flex-1" onClick={() => void authorize()} disabled={busy}>
            {busy && <Loader2 className="size-4 animate-spin" aria-hidden />}
            Autorizar
          </Button>
          <Button variant="outline" className="flex-1" onClick={cancel} disabled={busy}>
            Cancelar
          </Button>
        </div>
      </div>
    </main>
  );
}
