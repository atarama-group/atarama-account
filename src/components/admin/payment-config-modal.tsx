// Atarama Account — modal "Configurar MercadoPago" de Admin · Pagos. Espejo
// del modal de Admin · Email: formulario desde la especificación compartida
// (lib/payments/providers.ts), secretos que jamás vuelven al cliente, Guardar
// (PUT), Activar (POST) y Eliminar (DELETE en dos clics).
'use client';

import { useEffect, useState } from 'react';
import { Loader2, Save, ShieldCheck, Trash2, Zap } from 'lucide-react';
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
import { type PaymentProviderSpec } from '@/lib/payments/providers';
import { type PaymentProviderStatus } from './payments-view';

interface PaymentConfigModalProps {
  spec: PaymentProviderSpec | null;
  status: PaymentProviderStatus | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onSaved: () => void;
}

export function PaymentConfigModal({
  spec,
  status,
  open,
  onOpenChange,
  onSaved,
}: PaymentConfigModalProps) {
  const [values, setValues] = useState<Record<string, string>>({});
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'activate' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { toast } = useToast();

  // Al abrir, se precarga lo no secreto; el token SIEMPRE vacío (nunca vuelve
  // del servidor). Al cerrar, se olvida todo.
  useEffect(() => {
    if (open && spec) {
      const init: Record<string, string> = {};
      for (const f of spec.fields) {
        const v = status?.values[f.key];
        init[f.key] = typeof v === 'string' ? v : '';
      }
      setValues(init);
      setFieldError(null);
      setConfirmDelete(false);
    }
  }, [open, spec, status]);

  const set = (key: string, v: string) => setValues((prev) => ({ ...prev, [key]: v }));

  const save = async () => {
    if (!spec) return;
    setBusy('save');
    setFieldError(null);
    try {
      const res = await fetch('/api/admin/payments', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: spec.id, values }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFieldError(data.error ?? 'No se pudo guardar la configuración.');
        return;
      }
      toast({
        title: 'Configuración guardada',
        description: `${spec.name} listo para cobrar. El token queda cifrado en la base de datos.`,
      });
      onSaved();
      onOpenChange(false);
    } catch {
      // Pago: un fallo de red se AVISA en el formulario — nunca en silencio.
      setFieldError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(null);
    }
  };

  const activate = async () => {
    if (!spec) return;
    setBusy('activate');
    try {
      const res = await fetch('/api/admin/payments', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: spec.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        setFieldError(data.error ?? 'No se pudo activar el proveedor.');
        return;
      }
      toast({
        title: 'Servicio de cobros activado',
        description: `${spec.name} procesará los pagos de las apps.`,
      });
      onSaved();
      onOpenChange(false);
    } catch {
      setFieldError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(null);
    }
  };

  const remove = async () => {
    if (!spec) return;
    setBusy('delete');
    try {
      const res = await fetch('/api/admin/payments', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider: spec.id }),
      });
      if (!res.ok) {
        const data = await res.json().catch(() => ({}));
        setFieldError(data.error ?? 'No se pudo eliminar la configuración.');
        return;
      }
      toast({ title: 'Configuración eliminada', description: `${spec.name} vuelve a estar sin configurar.` });
      onSaved();
      onOpenChange(false);
    } catch {
      setFieldError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(null);
    }
  };

  if (!spec) return null;
  const configured = status?.configured ?? false;
  const working = busy !== null;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Configurar {spec.name}</DialogTitle>
          <DialogDescription>{spec.tagline}</DialogDescription>
        </DialogHeader>

        <div className="flex items-start gap-2.5 rounded-lg border border-sky-200 bg-sky-50 p-3 text-sm text-sky-900">
          <ShieldCheck className="mt-0.5 size-4 shrink-0 text-sky-600" aria-hidden />
          <p>
            El access token se guarda <strong>cifrado</strong> en la base de datos y nunca se
            vuelve a mostrar. Si ya hay uno guardado, déjalo vacío para conservarlo. También
            puedes dejarlo fuera del panel, en el{' '}
            <code className="rounded bg-sky-100 px-1 font-mono text-xs">.env</code> como{' '}
            <code className="rounded bg-sky-100 px-1 font-mono text-xs">MERCADOPAGO_ACCESS_TOKEN</code>:
            se detecta solo y el cobro funciona igual.
          </p>
        </div>

        <div className="grid gap-3">
          {spec.fields.map((f) => (
            <div key={f.key} className="space-y-1.5">
              <Label htmlFor={`payment-${f.key}`}>
                {f.label}
                {f.required && <span className="text-destructive"> *</span>}
              </Label>
              <Input
                id={`payment-${f.key}`}
                type={f.type === 'password' ? 'password' : 'text'}
                value={String(values[f.key] ?? '')}
                placeholder={
                  f.secret && configured ? '••••••••  (dejar vacío = sin cambios)' : f.placeholder
                }
                autoComplete="off"
                spellCheck={false}
                disabled={working}
                onChange={(e) => set(f.key, e.target.value)}
              />
              {f.hint && <p className="text-xs text-muted-foreground">{f.hint}</p>}
            </div>
          ))}
        </div>

        {fieldError && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {fieldError}
          </p>
        )}

        <DialogFooter className="flex flex-col gap-2 sm:flex-row sm:items-center sm:justify-between">
          {configured ? (
            <Button
              variant="ghost"
              size="sm"
              className="justify-start text-destructive hover:bg-destructive/10 hover:text-destructive"
              disabled={working}
              onClick={() => {
                if (confirmDelete) {
                  void remove();
                  return;
                }
                setConfirmDelete(true);
                setTimeout(() => setConfirmDelete(false), 3000);
              }}
            >
              {busy === 'delete' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Trash2 className="size-4" aria-hidden />
              )}
              {confirmDelete ? '¿Confirmar el borrado?' : 'Eliminar configuración'}
            </Button>
          ) : (
            <span />
          )}

          <div className="flex gap-2">
            {configured && !status?.active && (
              <Button variant="outline" onClick={() => void activate()} disabled={working}>
                {busy === 'activate' ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <Zap className="size-4" aria-hidden />
                )}
                Activar
              </Button>
            )}
            <Button onClick={() => void save()} disabled={working}>
              {busy === 'save' ? (
                <Loader2 className="size-4 animate-spin" aria-hidden />
              ) : (
                <Save className="size-4" aria-hidden />
              )}
              Guardar
            </Button>
          </div>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
