// Atarama Account — Admin · Pagos: los cobros de TODO el grupo salen desde
// aquí. Espejo de Admin · Email con UN proveedor (MercadoPago):
//   1. Proveedor: tarjeta con badge de estado (Activo / Configurado /
//      Detectado en el entorno / Sin configurar) y resumen enmascarado. El
//      token jamás llega a esta pantalla. ESCRIBIR es SOLO DEL OWNER.
//   2. Claves de cobro: listado read-only de las claves atpa_ de las apps
//      (se crean y revocan desde Admin · Aplicaciones).
//   3. Prueba manual: botón + modal para crear un enlace real de 1 USD y
//      comprobar el token de verdad.
// Solo owner/admin llegan: la barra lateral oculta la pestaña al soporte y
// la página y la API lo vuelven a comprobar.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { CreditCard, ExternalLink, RefreshCw, Wallet } from 'lucide-react';
import { ActionTile } from '@/components/account/action-tile';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import { PAYMENT_PROVIDERS, type PaymentProviderSpec } from '@/lib/payments/providers';
import { PaymentConfigModal } from './payment-config-modal';
import { PaymentKeysCard } from './payment-keys';
import { YapeConfigCard } from './yape-config-card';
import { PaymentTestModal } from './payment-test-modal';

export interface PaymentProviderStatus {
  id: string;
  configured: boolean;
  active: boolean;
  summary: string;
  values: Record<string, string>;
  updatedAt: string | null;
  updatedBy: string;
  envConfigured: boolean;
  envSummary: string;
}

export function AdminPaymentsView({ canEditConfig }: { canEditConfig: boolean }) {
  const [status, setStatus] = useState<PaymentProviderStatus[] | null>(null);
  const [error, setError] = useState(false);
  const [openFor, setOpenFor] = useState<PaymentProviderSpec | null>(null);
  const [testOpen, setTestOpen] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/admin/payments');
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
          <h1 className="text-2xl font-bold tracking-tight">Pagos</h1>
          <p className="text-sm text-muted-foreground">
            El servicio con el que las apps del grupo cobran en dólares. Guarda el
            token de MercadoPago (o déjalo en el .env) y cada app cobra con su clave.
          </p>
        </div>
        <div className="flex gap-2">
          {canEditConfig && (
            <Button size="sm" onClick={() => setTestOpen(true)}>
              <Wallet className="size-4" aria-hidden />
              Enlace de prueba
            </Button>
          )}
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            <RefreshCw className="size-4" aria-hidden />
            Actualizar
          </Button>
        </div>
      </div>

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
        {status === null &&
          !error &&
          PAYMENT_PROVIDERS.map((p) => <Skeleton key={p.id} className="h-20 rounded-xl" />)}

        {error && status === null && (
          <div className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground sm:col-span-2 lg:col-span-3">
            No se pudo cargar la configuración.{' '}
            <button className="underline" onClick={() => void load()}>
              Reintentar
            </button>
          </div>
        )}

        {status !== null &&
          PAYMENT_PROVIDERS.map((spec) => {
            const s = st(spec.id);
            const badge = !s ? null : s.active ? (
              <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Activo</Badge>
            ) : s.configured ? (
              <Badge variant="outline" className="border-emerald-300 text-emerald-700">Configurado</Badge>
            ) : s.envConfigured ? (
              <Badge variant="outline" className="border-sky-300 text-sky-700">En el entorno (.env)</Badge>
            ) : (
              <Badge variant="secondary">Sin configurar</Badge>
            );
            const description = s?.configured
              ? s.summary
              : s?.envConfigured
                ? s.envSummary
                : spec.tagline;
            return (
              <ActionTile
                key={spec.id}
                onClick={() => {
                  if (canEditConfig) setOpenFor(spec);
                }}
                icon={<CreditCard className="size-5 text-sky-700" aria-hidden />}
                iconClass="bg-sky-100"
                title={
                  <span className="flex items-center gap-2">
                    {spec.name}
                    {badge}
                  </span>
                }
                description={
                  <span className="block truncate font-mono text-xs">{description}</span>
                }
              />
            );
          })}
      </div>

      {status?.some((s) => s.envConfigured) && (
        <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <ExternalLink className="mt-0.5 size-4 shrink-0 text-sky-600" aria-hidden />
          <p>
            Hay credenciales de pagos <strong>en el entorno</strong> (.env o variables del
            sistema): los cobros funcionan aunque aquí no guardes nada. Lo que guardes
            en el panel tiene prioridad sobre el entorno.
          </p>
        </div>
      )}

      {!canEditConfig && (
        <p className="rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Consulta de solo lectura: guardar credenciales y activar proveedores es cosa del owner.
        </p>
      )}

      {/* Recarga externa Yape/Plin: número del grupo en BD (el .env es solo
          respaldo) — configuración de cobros, edición solo del owner. */}
      <YapeConfigCard canEdit={canEditConfig} />

      {/* Las apps hermanas cobran por aquí: sus claves de API. */}
      <PaymentKeysCard />

      <PaymentConfigModal
        spec={openFor}
        status={openFor ? st(openFor.id) : null}
        open={openFor !== null}
        onOpenChange={(o) => {
          if (!o) setOpenFor(null);
        }}
        onSaved={load}
      />

      <PaymentTestModal
        open={testOpen}
        onOpenChange={setTestOpen}
        activeProvider={
          status?.some((s) => s.active)
            ? PAYMENT_PROVIDERS.find((p) => p.id === status.find((s) => s.active)!.id)?.name ?? null
            : null
        }
        envConfigured={status?.some((s) => s.envConfigured) ?? false}
      />
    </div>
  );
}
