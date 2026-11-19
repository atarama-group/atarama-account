// Atarama Account — hero del landing: propuesta de valor + qué puede hacer el usuario.
// El contenido habla SOLO de beneficios visibles en el panel: nada de
// implementación interna (nombres de tecnologías, cifrados, versiones) —
// eso no le sirve de nada a quien usa la cuenta.
'use client';

import { AppWindow, ShieldCheck, UserRound } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface HeroProps {
  username: string | null;
  onLoginClick: () => void;
  onRegisterClick: () => void;
}

const FEATURES = [
  {
    icon: UserRound,
    title: 'Una cuenta para todo Atarama',
    text: 'Regístrate una sola vez y entra con la misma cuenta en todas las aplicaciones del grupo. Sin registros repetidos ni una contraseña distinta que recordar en cada app.',
  },
  {
    icon: ShieldCheck,
    title: 'Seguridad que trabaja por ti',
    text: 'Contraseñas robustas generadas automáticamente — tú solo eliges la longitud —, verificación opcional en dos pasos y registro de actividad para que siempre sepas qué ocurrió con tu cuenta.',
  },
  {
    icon: AppWindow,
    title: 'Tus aplicaciones, bajo control',
    text: 'Consulta en todo momento qué aplicaciones están conectadas a tu cuenta y administra su acceso desde un panel claro y ordenado.',
  },
];

export function Hero({ username, onLoginClick, onRegisterClick }: HeroProps) {
  return (
    <section className="flex w-full flex-1 flex-col items-center justify-center px-4 py-16 text-center sm:px-6 sm:py-24 lg:px-8">
      <h1 className="text-5xl font-extrabold tracking-tight sm:text-6xl">
        Una cuenta.<span className="text-emerald-600"> Todo Atarama.</span>
      </h1>
      <p className="mt-4 max-w-xl text-lg text-muted-foreground">
        <strong className="text-foreground">Atarama Account</strong> es la cuenta única del grupo:
        gestiona tu perfil, tu seguridad y tus aplicaciones conectadas desde un solo lugar.
        Simple por fuera, blindada por dentro.
      </p>

      {!username && (
        <div className="mt-8 flex flex-col gap-3 sm:flex-row">
          <Button size="lg" onClick={onRegisterClick}>
            Crear tu cuenta
          </Button>
          <Button size="lg" variant="outline" onClick={onLoginClick}>
            Ya tengo cuenta
          </Button>
        </div>
      )}

      <div className="mt-14 grid w-full gap-4 sm:grid-cols-3">
        {FEATURES.map((feature) => (
          <div
            key={feature.title}
            className="rounded-xl border bg-card p-5 text-left shadow-sm transition hover:shadow-md"
          >
            <feature.icon className="size-6 text-emerald-600" aria-hidden />
            <h3 className="mt-3 font-semibold">{feature.title}</h3>
            <p className="mt-1 text-sm leading-relaxed text-muted-foreground">{feature.text}</p>
          </div>
        ))}
      </div>
    </section>
  );
}
