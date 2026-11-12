// Atarama Account — tile de acción compartido por las 4 tarjetas de Seguridad:
// icono + título + descripción y una flecha al borde; el click abre el modal
// que corresponda (ninguna tarjeta muestra su contenido en la página).
// h-full para que cada tile iguale la altura de su vecino de cuadrícula.
'use client';

import type { ReactNode } from 'react';
import { ChevronRight } from 'lucide-react';

interface ActionTileProps {
  onClick: () => void;
  icon: ReactNode;
  iconClass: string;
  title: ReactNode;
  description: ReactNode;
}

export function ActionTile(props: ActionTileProps) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="group flex h-full w-full items-center gap-4 rounded-xl border bg-card p-5 text-left shadow-sm transition-colors hover:bg-accent/40"
    >
      <div
        className={`flex size-10 shrink-0 items-center justify-center rounded-lg ${props.iconClass}`}
      >
        {props.icon}
      </div>
      <span className="min-w-0 flex-1">
        <span className="block font-semibold">{props.title}</span>
        <span className="block text-sm text-muted-foreground">{props.description}</span>
      </span>
      <ChevronRight
        className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
        aria-hidden
      />
    </button>
  );
}
