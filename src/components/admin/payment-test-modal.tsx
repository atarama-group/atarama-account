// Atarama Account — modal "Crear enlace de pago de prueba" de Admin · Pagos.
// Espejo del modal de envío manual de Admin · Email: una preferencia REAL de
// MercadoPago (se puede abandonar sin cobrar) para verificar el token al
// instante — si es basura, aquí se ve el error real del proveedor.
'use client';

import { useEffect, useState } from 'react';
import { ExternalLink, Loader2, DollarSign } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { useToast } from '@/hooks/use-toast';

interface PaymentTestModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Nombre del proveedor activo; null = ninguno en BD (el .env puede servir). */
  activeProvider: string | null;
  /** true = hay token en el entorno: la prueba funciona sin BD. */
  envConfigured: boolean;
}

const EMPTY = { amount: '1', description: '' };

export function PaymentTestModal({ open, onOpenChange, activeProvider, envConfigured }: PaymentTestModalProps) {
  const [form, setForm] = useState(EMPTY);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [link, setLink] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  useEffect(() => {
    if (open) {
      setForm(EMPTY);
      setFieldError(null);
      setLink(null);
    }
  }, [open]);

  const set = (k: keyof typeof EMPTY, v: string) => setForm((prev) => ({ ...prev, [k]: v }));

  const create = async () => {
    setBusy(true);
    setFieldError(null);
    setLink(null);
    try {
      const res = await fetch('/api/admin/payments/test', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          amount: Number(form.amount),
          description: form.description,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setFieldError(data.error ?? 'No se pudo crear el enlace de pago.');
        return;
      }
      setLink(String(data.url));
      toast({ title: 'Enlace creado', description: 'Página de pago de MercadoPago lista.' });
    } catch {
      setFieldError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const amountNum = Number(form.amount);
  const amountOk = Number.isFinite(amountNum) && amountNum >= 0.5 && amountNum <= 1000;
  const providerName = activeProvider ?? (envConfigured ? 'detectado en el entorno (.env)' : null);
  const working = busy || !providerName;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Enlace de pago de prueba</DialogTitle>
          <DialogDescription>
            Crea una preferencia real de MercadoPago
            {providerName ? ` (${providerName})` : ''} y ábrela para comprobar el
            flujo completo. Nadie te cobrará si no pagas.
          </DialogDescription>
        </DialogHeader>

        {!providerName && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Ningún token disponible: configura MercadoPago en el panel o deja el
            MERCADOPAGO_ACCESS_TOKEN en el .env antes de crear enlaces.
          </p>
        )}

        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="pay-amount">
              Importe (USD)<span className="text-destructive"> *</span>
            </Label>
            <div className="relative">
              <DollarSign className="pointer-events-none absolute left-2.5 top-2.5 size-4 text-muted-foreground" aria-hidden />
              <Input
                id="pay-amount"
                type="number"
                min={0.5}
                max={1000}
                step={0.01}
                className="pl-8"
                value={form.amount}
                disabled={working}
                onChange={(e) => set('amount', e.target.value)}
              />
            </div>
            <p className="text-xs text-muted-foreground">Entre 0.50 y 1000 para la prueba.</p>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="pay-desc">
              Concepto<span className="text-destructive"> *</span>
            </Label>
            <Input
              id="pay-desc"
              value={form.description}
              placeholder="Suscripción Pro de Atarama"
              maxLength={200}
              disabled={working}
              onChange={(e) => set('description', e.target.value)}
            />
          </div>
        </div>

        {fieldError && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {fieldError}
          </p>
        )}

        {link && (
          <a
            href={link}
            target="_blank"
            rel="noopener noreferrer"
            className="flex items-center gap-2 rounded-lg border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm font-medium text-emerald-800 hover:bg-emerald-100"
          >
            <ExternalLink className="size-4 shrink-0" aria-hidden />
            Abrir la página de pago en MercadoPago
          </a>
        )}

        <DialogFooter>
          <Button onClick={() => void create()} disabled={working || !amountOk || form.description.trim() === ''}>
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <DollarSign className="size-4" aria-hidden />
            )}
            Crear enlace
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
