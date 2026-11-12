// Atarama Account — Admin · Email: el correo de TODO el grupo sale desde aquí.
// Tres bloques:
//   1. Proveedores: tarjetas al estilo de Seguridad (Resend, Brevo, SMTP) —
//      el click abre el modal de variables de cada uno; badge de estado
//      (Activo / Configurado / Sin configurar) y resumen enmascarado. Los
//      secretos jamás llegan a esta pantalla. ESCRIBIR es SOLO DEL OWNER:
//      los admins consultan (canEditConfig=false → tarjetas de solo lectura).
//   2. Claves de envío: listado read-only de las claves de las apps (se crean
//      y revocan desde Admin · Aplicaciones).
//   3. Envío manual: botón + modal para mandar un mensaje de prueba real
//      (EmailSendModal).
// Solo owner/admin llegan: la barra lateral oculta la pestaña al soporte y
// la página y la API lo vuelven a comprobar.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Mail, RefreshCw, Send, Server } from 'lucide-react';
import { ActionTile } from '@/components/account/action-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { EMAIL_PROVIDERS, type EmailProviderSpec } from '@/lib/email/providers';
import { EmailConfigModal } from './email-config-modal';
import { EmailKeysCard } from './email-keys';
import { EmailSendModal } from './email-send-modal';

export interface EmailProviderStatus {
  id: string;
  configured: boolean;
  active: boolean;
  summary: string;
  values: Record<string, string | number | boolean>;
  updatedAt: string | null;
  updatedBy: string;
}

const ICONS: Record<string, { icon: React.ReactNode; iconClass: string }> = {
  resend: { icon: <Send className="size-5 text-violet-700" aria-hidden />, iconClass: 'bg-violet-100' },
  brevo: { icon: <Mail className="size-5 text-sky-700" aria-hidden />, iconClass: 'bg-sky-100' },
  smtp: { icon: <Server className="size-5 text-amber-700" aria-hidden />, iconClass: 'bg-amber-100' },
};

function EstadoBadge({ status }: { status: EmailProviderStatus }) {
  if (status.active) {
    return (
      <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Activo</Badge>
    );
  }
  if (status.configured) {
    return <Badge variant="outline" className="border-emerald-300 text-emerald-700">Configurado</Badge>;
  }
  return <Badge variant="secondary">Sin configurar</Badge>;
}

export function AdminEmailView({ canEditConfig }: { canEditConfig: boolean }) {
  const [status, setStatus] = useState<EmailProviderStatus[] | null>(null);
  const [error, setError] = useState(false);
  const [openFor, setOpenFor] = useState<EmailProviderSpec | null>(null);
  const [sendOpen, setSendOpen] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/admin/email');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setStatus(data.providers);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const st = (id: string) => status?.find((s) => s.id === id) ?? null;

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Email</h1>
          <p className="text-sm text-muted-foreground">
            El servicio con el que Atarama enviará correos. Elige un proveedor y guarda
            sus variables: las claves quedan cifradas en la base de datos.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => setSendOpen(true)}>
            <Send className="size-4" aria-hidden />
            Enviar mensaje
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            <RefreshCw className="size-4" aria-hidden />
            Actualizar
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {status === null &&
          !error &&
          EMAIL_PROVIDERS.map((p) => <Skeleton key={p.id} className="h-20 rounded-xl" />)}

        {error && status === null && (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground sm:col-span-2 lg:col-span-3">
            No se pudo cargar la configuración.{' '}
            <button className="underline" onClick={() => void load()}>
              Reintentar
            </button>
          </div>
        )}

        {status !== null &&
          EMAIL_PROVIDERS.map((spec) => {
            const s = st(spec.id);
            const ic = ICONS[spec.id];
            return (
              <ActionTile
                key={spec.id}
                onClick={() => {
                  if (canEditConfig) setOpenFor(spec);
                }}
                icon={ic.icon}
                iconClass={ic.iconClass}
                title={
                  <span className="flex items-center gap-2">
                    {spec.name}
                    {s && <EstadoBadge status={s} />}
                  </span>
                }
                description={
                  s?.configured ? (
                    <span className="block truncate font-mono text-xs">{s.summary}</span>
                  ) : (
                    spec.tagline
                  )
                }
              />
            );
          })}
      </div>

      {!canEditConfig && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Consulta de solo lectura: guardar credenciales y activar proveedores es cosa del owner.
        </p>
      )}

      {/* Las apps hermanas envían por aquí: sus claves de API. */}
      <EmailKeysCard />

      <EmailConfigModal
        spec={openFor}
        status={openFor ? st(openFor.id) : null}
        open={openFor !== null}
        onOpenChange={(o) => {
          if (!o) setOpenFor(null);
        }}
        onSaved={load}
      />

      <EmailSendModal
        open={sendOpen}
        onOpenChange={setSendOpen}
        activeProvider={
          status?.find((s) => s.active)
            ? EMAIL_PROVIDERS.find((p) => p.id === status.find((s) => s.active)!.id)?.name ?? null
            : null
        }
      />
    </div>
  );
}
