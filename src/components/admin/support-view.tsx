// Atarama Account — Admin · Soporte: la COLA de tickets para el staff
// (owner/admin/support). Filtros por estado, fila por ticket con el usuario
// que lo abrió, y la conversación completa en el modal compartido: responder,
// adjuntar fotos/PDF y dar por finalizado. El usuario recibe en su historial
// el testigo de cada respuesta y cierre del staff.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Headset, Loader2 } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { TicketConversation, type ConversationMessage } from '@/components/support/conversation';
import { STATUS_LABELS, TICKET_STATUSES, isTicketStatus, type TicketStatus } from '@/lib/support';

interface AdminTicketRow {
  id: string;
  category: string;
  subject: string;
  status: string;
  createdAt: string;
  updatedAt: string;
  closedAt: string | null;
  closedBy: string | null;
  username: string;
  messages: number;
}

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export function AdminSupportView() {
  const { toast } = useToast();
  const [filter, setFilter] = useState<TicketStatus | ''>('');
  const [tickets, setTickets] = useState<AdminTicketRow[] | null>(null);
  const [openId, setOpenId] = useState<string | null>(null);
  const [detail, setDetail] = useState<{ ticket: AdminTicketRow; messages: ConversationMessage[] } | null>(null);
  const [busy, setBusy] = useState(false);

  const cargar = useCallback(async (f: TicketStatus | '') => {
    const qs = f ? `?status=${f}` : '';
    try {
      const res = await fetch(`/api/admin/support/tickets${qs}`);
      if (res.ok) {
        const d = (await res.json()) as { tickets: AdminTicketRow[] };
        setTickets(d.tickets);
      } else {
        setTickets([]);
      }
    } catch {
      // Fallo de red: lista vacía con aviso, nunca un rejection sin manejar.
      setTickets([]);
      toast({ title: 'Error de conexión al cargar la cola', variant: 'destructive' });
    }
  }, []);

  useEffect(() => {
    setTickets(null);
    void cargar(filter);
  }, [filter, cargar]);

  const abrirDetalle = async (id: string) => {
    setOpenId(id);
    setDetail(null);
    try {
      const res = await fetch(`/api/admin/support/tickets/${id}`);
      if (res.ok) {
        const d = (await res.json()) as { ticket: AdminTicketRow; messages: ConversationMessage[] };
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

  const responder = async (text: string, f: File | null) => {
    if (!openId) return false;
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set('body', text);
      if (f) fd.set('file', f);
      const res = await fetch(`/api/admin/support/tickets/${openId}`, { method: 'POST', body: fd });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        toast({ title: 'No se pudo enviar', description: d.error, variant: 'destructive' });
        return false;
      }
      await abrirDetalle(openId);
      await cargar(filter);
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
      const res = await fetch(`/api/admin/support/tickets/${openId}/close`, { method: 'POST' });
      if (!res.ok) {
        const d = (await res.json().catch(() => ({}))) as { error?: string };
        toast({ title: 'No se pudo cerrar', description: d.error, variant: 'destructive' });
        return false;
      }
      await abrirDetalle(openId);
      await cargar(filter);
      toast({ title: 'Ticket finalizado', description: 'El usuario verá el cierre en su historial.' });
      return true;
    } catch {
      toast({ title: 'Error de conexión', description: 'El ticket sigue abierto. Revisa tu red e inténtalo otra vez.', variant: 'destructive' });
      return false;
    } finally {
      setBusy(false);
    }
  };

  const badgeColor = (s: string) =>
    s === 'closed' ? 'text-muted-foreground' : s === 'open' ? 'text-amber-700' : 'text-emerald-700';

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Soporte</h1>
        <p className="text-sm text-muted-foreground">
          Los tickets que abren los usuarios: respóndelos en la misma conversación, adjunta pruebas y ciérralos al resolver.
        </p>
      </div>

      {/* Filtros por estado: «Pendiente de soporte» es lo que hay que atender */}
      <div className="flex flex-wrap gap-2">
        <Button variant={filter === '' ? 'default' : 'outline'} size="sm" onClick={() => setFilter('')}>
          Todos
        </Button>
        {TICKET_STATUSES.map((s) => (
          <Button key={s} variant={filter === s ? 'default' : 'outline'} size="sm" onClick={() => setFilter(s)}>
            {STATUS_LABELS[s]}
          </Button>
        ))}
      </div>

      {tickets === null ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Cargando la cola…
        </div>
      ) : tickets.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <Headset className="mx-auto size-8 text-muted-foreground/50" aria-hidden />
          <p className="mt-2 text-sm font-medium">Nada por aquí</p>
          <p className="mt-1 text-sm text-muted-foreground">
            {filter === 'open'
              ? 'No hay tickets pendientes de respuesta. Buen momento para respirar.'
              : 'Ningún ticket con este filtro todavía.'}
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
                <p className="truncate text-sm font-semibold">
                  @{t.username} — {t.subject}
                </p>
                <p className="text-xs text-muted-foreground">
                  {t.messages} mensaje(s) · abierto {fecha(t.createdAt)} · última actividad {fecha(t.updatedAt)}
                  {t.closedBy ? ` · cerrado por ${t.closedBy}` : ''}
                </p>
              </div>
              <Badge variant="outline" className={badgeColor(t.status)}>
                {isTicketStatus(t.status) ? STATUS_LABELS[t.status] : t.status}
              </Badge>
            </button>
          ))}
        </div>
      )}

      <Dialog open={openId !== null} onOpenChange={(o) => !o && setOpenId(null)}>
        <DialogContent className="sm:max-w-2xl">
          <DialogHeader>
            <DialogTitle>Atender ticket</DialogTitle>
            <DialogDescription>
              Tu respuesta marca el ticket como «Respondido por soporte» y el usuario lo ve al instante en su panel.
            </DialogDescription>
          </DialogHeader>
          {detail ? (
            <TicketConversation
              ticket={detail.ticket}
              messages={detail.messages}
              side="staff"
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
