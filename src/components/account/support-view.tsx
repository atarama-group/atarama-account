// Atarama Account — pestaña "Soporte" del usuario: abre tickets con asunto de
// la lista predeterminada + descripción + adjunto opcional, y sigue cada uno
// como una conversación (el soporte responde, tú contestas, cualquiera cierra).
// La conversación vive en el modal compartido (components/support); aquí solo
// está la lista, el formulario de creación y el estado.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { LifeBuoy, Loader2, MessageSquarePlus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { TicketConversation, type ConversationMessage } from '@/components/support/conversation';
import { TICKET_CATEGORIES, TICKET_BODY_MAX, STATUS_LABELS, isTicketStatus, type TicketStatus } from '@/lib/support';

interface TicketRow {
  id: string;
  category: string;
  subject: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  messages: number;
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export function SupportView() {
  const { toast } = useToast();
  const [tickets, setTickets] = useState<TicketRow[] | null>(null);
  const [nuevoOpen, setNuevoOpen] = useState(false);
  const [category, setCategory] = useState<string | null>(null);
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [creating, setCreating] = useState(false);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ ticket: TicketRow; messages: ConversationMessage[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const cargar = useCallback(async () => {
    const res = await fetch('/api/support/tickets');
    if (res.ok) {
      const d = (await res.json()) as { tickets: TicketRow[] };
      setTickets(d.tickets);
    } else {
      setTickets([]);
    }
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  const abrirDetalle = async (id: string) => {
    setOpenId(id);
    setDetail(null);
    try {
      const res = await fetch(`/api/support/tickets/${id}`);
      if (res.ok) {
        const d = (await res.json()) as { ticket: TicketRow; messages: ConversationMessage[] };
        setDetail(d);
      } else {
        setOpenId(null);
        toast({ title: 'No se pudo abrir el ticket', variant: 'destructive' });
      }
    } catch {
      // Fallo de red: sin esto, «Cargando conversación…» queda para siempre.
      setOpenId(null);
      toast({ title: 'Error de conexión', description: 'Revisa tu red e inténtalo otra vez.', variant: 'destructive' });
    }
  };

  const crear = async () => {
    if (!category || creating) return;
    if (body.trim().length === 0) {
      toast({ title: 'Falta la descripción', description: 'Cuéntanos tu caso con detalle.', variant: 'destructive' });
      return;
    }
    setCreating(true);
    try {
      const fd = new FormData();
      fd.set('category', category);
      fd.set('body', body.trim());
      if (file) fd.set('file', file);
      const res = await fetch('/api/support/tickets', { method: 'POST', body: fd });
      const d = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ title: 'No se pudo crear el ticket', description: d.error, variant: 'destructive' });
        return;
      }
      setNuevoOpen(false);
      setCategory(null);
      setBody('');
      setFile(null);
      await cargar();
      toast({ title: 'Ticket creado', description: 'El soporte lo verá en cuanto lo toque revisar la cola.' });
    } catch {
      // Fallo de red: el botón VUELVE (antes quedaba girando para siempre y
      // el diálogo bloqueado) y el usuario sabe que fue la conexión.
      toast({ title: 'Error de conexión', description: 'Tu ticket NO fue creado. Revisa tu red e inténtalo otra vez.', variant: 'destructive' });
    } finally {
      setCreating(false);
    }
  };

  const responder = async (text: string, f: File | null) => {
    if (!openId) return false;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('body', text);
      if (f) fd.set('file', f);
      const res = await fetch(`/api/support/tickets/${openId}`, { method: 'POST', body: fd });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        toast({ title: 'No se pudo enviar', description: d.error, variant: 'destructive' });
        return false;
      }
      await abrirDetalle(openId);
      await cargar();
      return true;
    } catch {
      toast({ title: 'Error de conexión', description: 'Tu respuesta NO fue enviada. Revisa tu red e inténtalo otra vez.', variant: 'destructive' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const cerrar = async () => {
    if (!openId) return false;
    setBusy(true);
    try {
      const res = await fetch(`/api/support/tickets/${openId}/close`, { method: 'POST' });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        toast({ title: 'No se pudo cerrar', description: d.error, variant: 'destructive' });
        return false;
      }
      await abrirDetalle(openId);
      await cargar();
      toast({ title: 'Ticket finalizado', description: 'Queda en tu historial por si necesitas el seguimiento.' });
      return true;
    } catch {
      toast({ title: 'Error de conexión', description: 'El ticket sigue abierto. Revisa tu red e inténtalo otra vez.', variant: 'destructive' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Soporte</h1>
          <p className="text-sm text-muted-foreground">
            Problemas con pagos, créditos o tu cuenta: abre un ticket y sigue la conversación hasta resolverlo.
          </p>
        </div>
        <Button onClick={() => setNuevoOpen(true)}>
          <MessageSquarePlus className="size-4" aria-hidden />
          Abrir un ticket
        </Button>
      </div>

      {/* Cola del usuario: los más recientemente activos primero */}
      {tickets === null ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Cargando tus tickets…
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <LifeBuoy className="mx-auto size-8 text-muted-foreground/50" aria-hidden />
          <p className="mt-2 text-sm font-medium">Aún no tienes tickets</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Cuando algo falle —un pago que no llega, un cobro raro— ábrelo aquí y el soporte te responde en la misma conversación.
          </p>
        </div>
      ) : (
        <div className="space-y-2">
          {tickets.map((t) => (
            <button
              key={t.id}
              onClick={() => void abrirDetalle(t.id)}
              className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4 text-left shadow-sm transition hover:border-emerald-600/40"
            >
              <div className="min-w-0">
                <p className="truncate text-sm font-semibold">{t.subject}</p>
                <p className="text-xs text-muted-foreground">
                  {t.messages} mensaje(s) · última actividad {fecha(t.updatedAt)}
                </p>
              </div>
              <Badge variant="outline" className={t.status === 'closed' ? 'text-muted-foreground' : t.status === 'open' ? 'text-amber-700' : 'text-emerald-700'}>
                {isTicketStatus(t.status) ? STATUS_LABELS[t.status as TicketStatus] : t.status}
              </Badge>
            </button>
          ))}
        </div>
      )}

      {/* Nuevo ticket: asunto de la lista + descripción + adjunto */}
      <Dialog open={nuevoOpen} onOpenChange={(o) => !creating && setNuevoOpen(o)}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Nuevo ticket de soporte</DialogTitle>
            <DialogDescription>
              Elige el asunto que más se parezca y describe tu caso. Si tienes una foto del comprobante o un documento, adjúntala.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="grid gap-2 sm:grid-cols-2">
              {TICKET_CATEGORIES.map((c) => (
                <button
                  key={c.key}
                  onClick={() => setCategory(c.key)}
                  className={`rounded-lg border p-3 text-left text-sm transition ${
                    category === c.key ? 'border-emerald-600 bg-emerald-50' : 'bg-card hover:border-emerald-600/40'
                  }`}
                >
                  <p className="font-medium">{c.label}</p>
                  <p className="mt-0.5 text-xs text-muted-foreground">{c.hint}</p>
                </button>
              ))}
            </div>
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={5}
              maxLength={TICKET_BODY_MAX}
              placeholder="Describe tu caso: qué pasó, cuándo, y en qué app. Con detalles resolvemos más rápido."
              className="w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-600/30"
            />
            <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
              Adjuntar foto o PDF (≤ 5 MB): {file ? file.name : 'ninguno'}
              <input
                type="file"
                accept="image/jpeg,image/png,image/webp,application/pdf"
                className="hidden"
                onChange={(e) => {
                  const f = e.target.files?.[0] ?? null;
                  // Rechazo en cliente: no hacer subir 200 MB para que el
                  // server los rechace.
                  if (f && f.size > 5_000_000) {
                    toast({ title: 'Adjunto demasiado grande', description: 'Máximo 5 MB.', variant: 'destructive' });
                    return;
                  }
                  setFile(f);
                }}
              />
            </label>
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setNuevoOpen(false)} disabled={creating}>
              Cancelar
            </Button>
            <Button onClick={() => void crear()} disabled={creating || !category}>
              {creating ? <Loader2 className="size-4 animate-spin" aria-hidden /> : null}
              Crear ticket
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Conversación del ticket */}
      <Dialog open={openId !== null} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Ticket de soporte</DialogTitle>
            <DialogDescription>
              Respondé con el botón Enviar; con «Dar por finalizado» cierras el ticket cuando esté resuelto.
            </DialogDescription>
          </DialogHeader>
          {detail ? (
            <TicketConversation
              ticket={detail.ticket}
              messages={detail.messages}
              side="user"
              busy={busy}
              onReply={responder}
              onClose={cerrar}
            />
          ) : (
            <div className="flex items-center gap-2 py-6 text-sm text-muted-foreground">
              <Loader2 className="size-4 animate-spin" aria-hidden /> Cargando conversación…
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
}
