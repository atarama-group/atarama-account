// Atarama Account — modal "Enviar mensaje" de Admin · Email: envío MANUAL
// (owner/admin) para probar la configuración de verdad o mandar una carta
// puntual. Un solo destinatario (esto no es mailing masivo: para eso están
// las apps con su clave). El servidor siempre responde con el resultado real
// del proveedor activo — si la API key es una basura, aquí se ve al instante.
'use client';

import { useEffect, useState } from 'react';
import { Loader2, Send } from 'lucide-react';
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

interface EmailSendModalProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Nombre del proveedor activo; null = ninguno (se avisa y se bloquea). */
  activeProvider: string | null;
}

const EMPTY = { to: '', subject: '', text: '', asHtml: false };

export function EmailSendModal({ open, onOpenChange, activeProvider }: EmailSendModalProps) {
  const [form, setForm] = useState(EMPTY);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  // Al abrir, limpio; al cerrar también (un correo manual no se reutiliza).
  useEffect(() => {
    if (open) {
      setForm(EMPTY);
      setFieldError(null);
    }
  }, [open]);

  const set = (k: keyof typeof EMPTY, v: string | boolean) =>
    setForm((prev) => ({ ...prev, [k]: v }));

  const send = async () => {
    setBusy(true);
    setFieldError(null);
    try {
      const res = await fetch('/api/admin/email/send', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          to: form.to.trim(),
          subject: form.subject,
          [form.asHtml ? 'html' : 'text']: form.text,
        }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.ok) {
        setFieldError(data.error ?? 'No se pudo enviar el mensaje.');
        return;
      }
      toast({
        title: 'Mensaje enviado',
        description: `Entregado a la cola de ${String(data.provider)}.`,
      });
      onOpenChange(false);
    } catch {
      setFieldError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  const working = busy || !activeProvider;

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="sm:max-w-lg">
        <DialogHeader>
          <DialogTitle>Enviar mensaje</DialogTitle>
          <DialogDescription>
            Prueba el servicio de verdad: el correo sale por el proveedor activo
            {activeProvider ? ` (${activeProvider})` : ''}.
          </DialogDescription>
        </DialogHeader>

        {!activeProvider && (
          <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-900">
            Ningún proveedor está activo: configura y activa uno antes de enviar.
          </p>
        )}

        <div className="grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="send-to">
              Destinatario<span className="text-destructive"> *</span>
            </Label>
            <Input
              id="send-to"
              type="email"
              value={form.to}
              placeholder="persona@ejemplo.com"
              autoComplete="off"
              disabled={working}
              onChange={(e) => set('to', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="send-subject">
              Asunto<span className="text-destructive"> *</span>
            </Label>
            <Input
              id="send-subject"
              value={form.subject}
              placeholder="Hola desde Atarama"
              maxLength={200}
              disabled={working}
              onChange={(e) => set('subject', e.target.value)}
            />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="send-text">
              Mensaje<span className="text-destructive"> *</span>
            </Label>
            <textarea
              id="send-text"
              className="flex min-h-28 w-full rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring disabled:cursor-not-allowed disabled:opacity-50"
              value={form.text}
              placeholder={form.asHtml ? '<p>Contenido <strong>HTML</strong></p>' : 'El cuerpo del mensaje…'}
              maxLength={form.asHtml ? 60000 : 20000}
              disabled={working}
              onChange={(e) => set('text', e.target.value)}
            />
            <label className="flex items-center gap-2 text-sm font-medium">
              <input
                type="checkbox"
                className="size-4 accent-emerald-600"
                checked={form.asHtml}
                disabled={busy}
                onChange={(e) => set('asHtml', e.target.checked)}
              />
              El mensaje es HTML
            </label>
          </div>
        </div>

        {fieldError && (
          <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
            {fieldError}
          </p>
        )}

        <DialogFooter>
          <Button onClick={() => void send()} disabled={working || form.to.trim() === ''}>
            {busy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Send className="size-4" aria-hidden />
            )}
            Enviar
          </Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}
