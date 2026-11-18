// Atarama Account — pestaña "Seguridad": cuatro tarjetas idénticas en
// cuadrícula (cambiar contraseña, sesiones activas, verificación en dos pasos
// e historial de actividad). Ninguna muestra su contenido en la página: el
// click —o la flecha al borde— abre su modal. Los formularios y listas pesadas
// viven dentro del modal; la página respira y cada fila de tiles comparte
// altura (h-full en ActionTile).
'use client';

import { useState } from 'react';
import { KeyRound, MonitorSmartphone } from 'lucide-react';
import { ActionTile } from './action-tile';
import { EmailRecoveryCard } from './email-recovery-card';
import { ChangePasswordModal } from './change-password-modal';
import { TwoFactorCard } from './two-factor-card';
import { SessionsModal } from './sessions-modal';
import { ActivityCard } from './activity-card';
import { PrivacyCard } from './privacy-card';
import { NotificationsCard } from './notifications-card';

interface SecurityViewProps {
  username: string;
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

      {/* Recuperación: el correo verificado es la vía para volver a entrar.
          Recordatorio solo si NO tiene correo y NO pidió no recibir mensajes. */}
      <EmailRecoveryCard />

      {/* Las 4 tarjetas en cuadrícula; cada tile estira a la altura de su vecino */}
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
        <TwoFactorCard />
        <ActivityCard />
      </div>

      {/* Privacidad: export de TODOS los datos (ZIP) + bloqueo de correos */}
      <PrivacyCard />

      {/* Notificaciones: qué categorías llegan por correo (seguridad siempre) */}
      <NotificationsCard />

      <ChangePasswordModal
        username={username}
        open={passwordOpen}
        onOpenChange={setPasswordOpen}
      />
      <SessionsModal open={sessionsOpen} onOpenChange={setSessionsOpen} />
    </div>
  );
}
