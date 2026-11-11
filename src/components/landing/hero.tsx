// Atarama Account — hero del landing: Hola Mundo + propuesta de valor
'use client';

import { KeyRound, ShieldCheck, SlidersHorizontal } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface HeroProps {
  username: string | null;
  onLoginClick: () => void;
  onRegisterClick: () => void;
}

const FEATURES = [
  {
    icon: KeyRound,
    title: 'Te creamos la contraseña',
    text: 'No inventes contraseñas débiles: generamos una fuerte, única y criptográficamente aleatoria.',
  },
  {
    icon: SlidersHorizontal,
    title: 'Tú eliges la dificultad',
    text: 'Con un deslizador decides cuántos caracteres tendrá. Cuantos más, más difícil de romper.',
  },
  {
    icon: ShieldCheck,
    title: 'Sesión blindada',
    text: 'Contraseñas cifradas con bcrypt y sesión en cookie httpOnly firmada con JWT. Imposible leerla desde el navegador.',
  },
];

export function Hero({ username, onLoginClick, onRegisterClick }: HeroProps) {
  return (
    <section className="mx-auto flex w-full max-w-5xl flex-1 flex-col items-center justify-center px-4 py-16 text-center sm:py-24">
      <h1 className="text-5xl font-extrabold tracking-tight sm:text-6xl">
        Hola Mundo<span className="text-emerald-600">.</span>
      </h1>
      <p className="mt-4 max-w-xl text-lg text-muted-foreground">
        Bienvenido a <strong className="text-foreground">Atarama Account</strong>, tu cuenta
        única para todo Atarama Group. Simple por fuera, blindada por dentro.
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
