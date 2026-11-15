// Atarama Account — aviso de cookies + elección guardada.
//
// El sistema usa UNA sola cookie: la de sesión (estrictamente necesaria).
// No hay analítica, publicidad ni rastreo — nunca los hubo — y este aviso lo
// dice explícitamente porque el usuario merece saber POR QUÉ no hay nada que
// desactivar. La elección se guarda en localStorage (¡no en una cookie!: sería
// absurdo usar una cookie para recordar que no quiere cookies).
//   'atarama-cookie-consent' = 'accepted' | 'rejected' (+ fecha ISO).
// Rechazar NO rompe nada técnico (no hay cookies opcionales), pero la página
// de política (/cookies) y este aviso muestran EL IMPACTO REAL si el usuario
// también se niega a la cookie de sesión: sin ella no hay forma técnica de
// mantener una sesión — es el único mecanismo de autenticación del sistema.
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Check, CircleAlert, Cookie, ShieldCheck, X } from 'lucide-react';
import { Button } from '@/components/ui/button';

const CONSENT_KEY = 'atarama-cookie-consent';

function store(value: 'accepted' | 'rejected') {
  try {
    localStorage.setItem(CONSENT_KEY, JSON.stringify({ value, at: new Date().toISOString() }));
  } catch {
    /* modo privado: se volverá a mostrar en la próxima visita — aceptable */
  }
}

/** Montado en el layout raíz: aparece en la primera visita hasta elegir. */
export function CookieBanner() {
  const [visible, setVisible] = useState(false);
  const [showImpact, setShowImpact] = useState(false);

  useEffect(() => {
    try {
      if (!localStorage.getItem(CONSENT_KEY)) setVisible(true);
    } catch {
      setVisible(true);
    }
  }, []);

  if (!visible) return null;

  const accept = () => {
    store('accepted');
    setVisible(false);
  };
  const reject = () => {
    // Primera pulsación: enseña el impacto real en vez de cerrar a ciegas.
    if (!showImpact) {
      setShowImpact(true);
      return;
    }
    store('rejected');
    setVisible(false);
  };

  return (
    <div
      role="dialog"
      aria-label="Aviso de cookies"
      className="fixed bottom-4 left-4 right-4 z-40 max-w-sm rounded-xl border bg-card p-4 shadow-lg sm:right-auto"
    >
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100">
          <Cookie className="size-4.5 text-emerald-700" aria-hidden />
        </span>
        <div>
          <p className="text-sm font-semibold">Sobre las cookies aquí</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Usamos <strong>una sola cookie</strong>: la de tu sesión (imprescindible para
            mantenerte identificado). <strong>Cero</strong> analítica, publicidad o rastreo.
          </p>
        </div>
      </div>

      {showImpact && (
        <div className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <p className="font-semibold">Si rechazas, esto es lo que cambia:</p>
          <ul className="mt-1.5 grid gap-1 text-xs leading-relaxed">
            <li>· No hay cookies opcionales que cortar: la rechazada sería la de sesión.</li>
            <li>· Sin la cookie de sesión no puedes iniciar sesión ni mantenerla (panel, admin, SSO de las apps hermanas).</li>
            <li>· La portada pública y esta política siguen funcionando: no necesitan cookie.</li>
            <li>· ¿Cómo lo resolvemos? No hay plan B sin cookie — guardarse la sesión en la URL o en localStorage sería INSEGURO (robo por enlaces/XSS). Por eso la cookie es la única vía.</li>
          </ul>
        </div>
      )}

      <div className="mt-3 flex flex-wrap items-center gap-2">
        <Button size="sm" onClick={accept}>
          <Check className="size-4" aria-hidden />
          Aceptar
        </Button>
        <Button size="sm" variant="outline" onClick={reject}>
          <X className="size-4" aria-hidden />
          {showImpact ? 'Rechazar de todos modos' : 'Rechazar'}
        </Button>
        <Link
          href="/cookies"
          className="text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Más información
        </Link>
        <Link
          href="/privacidad"
          className="text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Privacidad
        </Link>
        <Link
          href="/legal"
          className="text-sm font-medium text-muted-foreground underline underline-offset-2 hover:text-foreground"
        >
          Términos
        </Link>
      </div>
    </div>
  );
}

/** Botón de /cookies: borra la elección para que el aviso vuelva a aparecer. */
export function CookieConsentReset() {
  const [done, setDone] = useState(false);
  const reset = () => {
    try {
      localStorage.removeItem(CONSENT_KEY);
      setDone(true);
    } catch {
      /* nada que borrar */
    }
  };
  if (done) {
    return (
      <p className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 p-3 text-sm text-emerald-900">
        <ShieldCheck className="size-4 shrink-0" aria-hidden />
        Elección borrada: el aviso volverá a aparecer la próxima vez que abras Atarama Account.
      </p>
    );
  }
  return (
    <Button variant="outline" onClick={reset}>
      <CircleAlert className="size-4" aria-hidden />
      Volver a mostrar el aviso de cookies
    </Button>
  );
}
