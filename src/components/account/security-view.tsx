// Atarama Account — pestaña "Seguridad": dos acciones lado a lado (cambiar
// contraseña y sesiones activas, cada una abre su modal), verificación en dos
// pasos e historial de actividad como tarjetas. Formularios y listas pesadas
// en modal; la página respira.
'use client';

import { useState } from 'react';
import { ChevronRight, KeyRound, MonitorSmartphone } from 'lucide-react';
import { ChangePasswordModal } from './change-password-modal';
import { TwoFactorCard } from './two-factor-card';
import { SessionsModal } from './sessions-modal';
import { ActivityCard } from './activity-card';

interface SecurityViewProps {
  username: string;
}

/** Botón-tile de acción: icono + título + descripción, con flecha al borde. */
function ActionTile(props: {
  onClick: () => void;
  icon: React.ReactNode;
  iconClass: string;
  title: string;
  description: string;
}) {
  return (
    <button
      type="button"
      onClick={props.onClick}
      className="group flex items-center gap-4 rounded-xl border bg-card p-5 text-left shadow-sm transition-colors hover:bg-accent/40"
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

export function SecurityView({ username }: SecurityViewProps) {
  const [passwordOpen, setPasswordOpen] = useState(false);
  const [sessionsOpen, setSessionsOpen] = useState(false);

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Seguridad</h1>
        <p className="text-sm text-muted-foreground">
          Protege el acceso a tu cuenta de Atarama.
        </p>
      </div>

      {/* Acciones lado a lado: contraseña | sesiones, cada una en su modal */}
      <div className="grid gap-3 sm:grid-cols-2">
        <ActionTile
          onClick={() => setPasswordOpen(true)}
          icon={<KeyRound className="size-5 text-emerald-700" aria-hidden />}
          iconClass="bg-emerald-100"
          title="Cambiar contraseña"
          description="La escribes tú o la genera Atarama. Al guardar, cerramos las sesiones de los demás dispositivos."
        />
        <ActionTile
          onClick={() => setSessionsOpen(true)}
          icon={<MonitorSmartphone className="size-5 text-sky-700" aria-hidden />}
          iconClass="bg-sky-100"
          title="Sesiones activas"
          description="Dónde está tu cuenta abierta. Cierra con un clic la que no reconozcas."
        />
      </div>

      {/* Verificación e historial, uno al costado del otro en pantallas anchas */}
      <div className="grid items-start gap-6 lg:grid-cols-2">
        <TwoFactorCard />
        <ActivityCard />
      </div>

      <ChangePasswordModal
        username={username}
        open={passwordOpen}
        onOpenChange={setPasswordOpen}
      />
      <SessionsModal open={sessionsOpen} onOpenChange={setSessionsOpen} />
    </div>
  );
}
