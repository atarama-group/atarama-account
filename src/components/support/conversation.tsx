// Atarama Account — conversación de un ticket de soporte: el panel compartido
// por la vista del usuario y la del staff. El LADO de cada burbuja lo decide
// `side` (quién está mirando): sus propios mensajes a la derecha, los del otro
// lado a la izquierda. Los adjuntos (JPG/PNG/WEBP/PDF guardados en bytea) se
// sirven por /api/support/tickets/:id/file/:messageId — el JSON de la
// conversación nunca transporta bytes.
'use client';

import { useState } from 'react';
import { FileText, Loader2, Paperclip, SendHorizonal, XCircle } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { STATUS_LABELS, TICKET_BODY_MAX, isTicketStatus } from '@/lib/support';
import { useToast } from '@/hooks/use-toast';

export interface ConversationMessage {
  id: string;
  senderRole: 'user' | 'staff';
  body: string;
  hasFile: boolean;
  fileType: string | null;
  fileName: string | null;
  createdAt: string;
}

export interface ConversationTicket {
  id: string;
  subject: string;
  category: string;
  status: string;
  closedBy?: string | null;
  username?: string;
}

function fecha(iso: string): string {
  return new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
}

export function TicketConversation({
  ticket,
  messages,
  side,
  busy,
  onReply,
  onClose,
}: {
  ticket: ConversationTicket;
  messages: ConversationMessage[];
  side: 'user' | 'staff';
  busy: boolean;
  onReply: (body: string, file: File | null) => Promise<boolean>;
  onClose: () => Promise<boolean>;
}) {
  const [body, setBody] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [sending, setSending] = useState(false);
  const { toast } = useToast();
  const closed = ticket.status === 'closed';

  const enviar = async () => {
    if (sending || (body.trim().length === 0 && !file)) return;
    setSending(true);
    const ok = await onReply(body.trim(), file);
    setSending(false);
    if (ok) {
      setBody('');
      setFile(null);
    }
  };

  return (
    <div className="flex flex-col gap-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="text-sm">
          <p className="font-semibold">{ticket.subject}</p>
          <p className="text-xs text-muted-foreground">
            {ticket.username ? `Abierto por @${ticket.username} · ` : ''}
            {messages.length} mensaje(s){closed && ticket.closedBy ? ` · cerrado por ${ticket.closedBy}` : ''}
          </p>
        </div>
        <Badge variant="outline" className={closed ? 'text-muted-foreground' : ticket.status === 'open' ? 'text-amber-700' : 'text-emerald-700'}>
          {isTicketStatus(ticket.status) ? STATUS_LABELS[ticket.status] : ticket.status}
        </Badge>
      </div>

      {/* La conversación: burbujas, adjuntos incrustados y fecha corta */}
      <div className="max-h-[46vh] space-y-3 overflow-y-auto rounded-lg border bg-muted/30 p-3">
        {messages.map((m) => {
          const own = (side === 'user' && m.senderRole === 'user') || (side === 'staff' && m.senderRole === 'staff');
          return (
            <div key={m.id} className={`flex flex-col ${own ? 'items-end' : 'items-start'}`}>
              <div
                className={`max-w-[85%] space-y-2 rounded-xl px-3.5 py-2 text-sm ${
                  own ? 'bg-emerald-600 text-white' : 'bg-card border shadow-sm'
                }`}
              >
                <p className="whitespace-pre-wrap break-words">{m.body}</p>
                {m.hasFile &&
                  (m.fileType?.startsWith('image/') ? (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img
                      src={`/api/support/tickets/${ticket.id}/file/${m.id}`}
                      alt={m.fileName ?? 'adjunto'}
                      className="max-h-44 rounded-lg border"
                    />
                  ) : (
                    <a
                      href={`/api/support/tickets/${ticket.id}/file/${m.id}`}
                      target="_blank"
                      rel="noopener noreferrer"
                      className={`flex items-center gap-1.5 text-xs underline ${own ? 'text-white' : ''}`}
                    >
                      <FileText className="size-3.5 shrink-0" aria-hidden />
                      {m.fileName ?? 'adjunto'}
                    </a>
                  ))}
                <p className={`text-[10px] ${own ? 'text-white/70' : 'text-muted-foreground'}`}>
                  {side === 'user' ? (m.senderRole === 'staff' ? 'Soporte' : 'Tú') : m.senderRole === 'staff' ? 'Staff' : 'Usuario'} · {fecha(m.createdAt)}
                </p>
              </div>
            </div>
          );
        })}
      </div>

      {closed ? (
        <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
          <XCircle className="size-3.5 shrink-0" aria-hidden />
          Ticket finalizado
          {ticket.closedBy ? ` por ${ticket.closedBy}` : ''}. No admite más mensajes; si el problema vuelve, abre uno nuevo.
        </p>
      ) : (
        <>
          <div className="space-y-2">
            <textarea
              value={body}
              onChange={(e) => setBody(e.target.value)}
              rows={3}
              maxLength={TICKET_BODY_MAX}
              placeholder={side === 'user' ? 'Escribe tu respuesta al soporte…' : 'Responde al usuario…'}
              className="w-full rounded-lg border bg-card px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-600/30"
            />
            <div className="flex flex-wrap items-center justify-between gap-2">
              <label className="flex cursor-pointer items-center gap-1.5 text-xs text-muted-foreground hover:text-foreground">
                <Paperclip className="size-3.5" aria-hidden />
                {file ? file.name : 'Adjuntar foto o PDF (≤ 5 MB)'}
                <input
                  type="file"
                  accept="image/jpeg,image/png,image/webp,application/pdf"
                  className="hidden"
                  onChange={(e) => {
                    const f = e.target.files?.[0] ?? null;
                    // Rechazo en cliente: el rótulo promete ≤ 5 MB y no hace
                    // falta subir 200 MB para que el server los rechace.
                    if (f && f.size > 5_000_000) {
                      toast({ title: 'Adjunto demasiado grande', description: 'Máximo 5 MB.', variant: 'destructive' });
                      return;
                    }
                    setFile(f);
                  }}
                />
              </label>
              <div className="flex items-center gap-2">
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={busy || sending}
                  onClick={() => void onClose()}
                >
                  Dar por finalizado
                </Button>
                <Button size="sm" disabled={busy || sending || (body.trim().length === 0 && !file)} onClick={() => void enviar()}>
                  {sending ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <SendHorizonal className="size-4" aria-hidden />}
                  Enviar
                </Button>
              </div>
            </div>
          </div>
        </>
      )}
    </div>
  );
}
