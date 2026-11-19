// Atarama Account — modal "Configurar proveedor" de Admin · Email: el
// formulario de variables de UN proveedor (Resend, Brevo o SMTP genérico),
// renderizado desde la especificación compartida (lib/email/providers.ts).
// Reglas de los secretos: el servidor jamás los devuelve, así que el input
// arranca siempre vacío y, si ya hay algo guardado, su placeholder recuerda
// que "dejar vacío = sin cambios". Guardar (PUT), Activar (POST, exclusivo:
// apaga a los demás) y Eliminar (DELETE, en dos clics para no meter la pata).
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
import { type EmailProviderSpec } from '@/lib/email/providers';
import { type EmailProviderStatus } from './email-view';

interface EmailConfigModalProps {
  /** Proveedor abierto; null = modal cerrado. */
  spec: EmailProviderSpec | null;
  /** Estado actual de ese proveedor (valores NO secretos precargados). */
  status: EmailProviderStatus | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Recarga el estado de las tarjetas tras guardar/activar/borrar. */
  onSaved: () => void;
}

export function EmailConfigModal({
  spec,
  status,
  open,
  onOpenChange,
  onSaved,
}: EmailConfigModalProps) {
  const [values, setValues] = useState<Record<string, string | boolean>>({});
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState<'save' | 'activate' | 'delete' | null>(null);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const { toast } = useToast();

  // Al abrir, se precarga lo no secreto; los secretos SIEMPRE vacíos (nunca
  // vuelven del servidor). Al cerrar, se olvida todo.
  useEffect(() => {
    if (open && spec) {
      const init: Record<string, string | boolean> = {};
      for (const f of spec.fields) {
        const v = status?.values[f.key];
        init[f.key] =
          f.type === 'checkbox'
            ? v === true
            : typeof v === 'string' || typeof v === 'number'
              ? String(v)
              : '';
      }
      setValues(init);
      setFieldError(null);
      setConfirmDelete(false);
    }
  }, [open, spec, status]);

  const set = (key: string, v: string | boolean) =>
    setValues((prev) => ({ ...prev, [key]: v }));

  const save = async () => {
    if (!spec) return;
    setBusy('save');
    setFieldError(null);
    try {
      const res = await fetch('/api/admin/email', {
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
        description: `${spec.name} listo para enviar. Las claves quedan cifradas en la base de datos.`,
      });
      onSaved();
      onOpenChange(false);
    } catch {
      setFieldError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(null);
    }
  };

  const activate = async () => {
    if (!spec) return;
    setBusy('activate');
    try {
      const res = await fetch('/api/admin/email', {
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
        title: 'Servicio activado',
        description: `${spec.name} enviará los correos de Atarama.`,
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
      const res = await fetch('/api/admin/email', {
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
            Los campos marcados como clave o contraseña se guardan{' '}
            <strong>cifrados</strong> en la base de datos y nunca se vuelven a mostrar.
            Si ya hay uno guardado, déjalo vacío para conservarlo.
          </p>
        </div>

        <div className="grid gap-3">
          {spec.fields.map((f) => (
            <div key={f.key} className="space-y-1.5">
              {f.type === 'checkbox' ? (
                <label className="flex items-center gap-2 text-sm font-medium">
                  <input
                    type="checkbox"
                    className="size-4 accent-emerald-600"
                    checked={values[f.key] === true}
                    onChange={(e) => set(f.key, e.target.checked)}
                    disabled={working}
                  />
                  {f.label}
                </label>
              ) : (
                <Label htmlFor={`email-${f.key}`}>
                  {f.label}
                  {f.required && <span className="text-destructive"> *</span>}
                </Label>
              )}

              {f.type !== 'checkbox' && (
                <Input
                  id={`email-${f.key}`}
                  type={f.type === 'number' ? 'number' : f.type === 'password' ? 'password' : 'text'}
                  value={String(values[f.key] ?? '')}
                  placeholder={
                    f.secret && configured ? '••••••••  (dejar vacío = sin cambios)' : f.placeholder
                  }
                  autoComplete="off"
                  spellCheck={false}
                  min={f.type === 'number' ? 1 : undefined}
                  max={f.type === 'number' ? 65535 : undefined}
                  disabled={working}
                  onChange={(e) => set(f.key, e.target.value)}
                />
              )}
              {f.hint && f.type !== 'checkbox' && (
                <p className="text-xs text-muted-foreground">{f.hint}</p>
              )}
              {f.hint && f.type === 'checkbox' && (
                <p className="text-xs font-normal text-muted-foreground">{f.hint}</p>
              )}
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
