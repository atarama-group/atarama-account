// Atarama Account — fila de evento de actividad, compartida por el modal de
// actividad y por la tabla del Historial (ahí lleva además la columna de IP).
'use client';

import { Loader2, Trash2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { EVENT_META, fallbackMeta, fecha, type ActivityEvent } from './activity-meta';

interface ActivityRowProps {
  event: ActivityEvent;
  /** La tabla completa muestra la IP en columna; el modal la omite. */
  showIp?: boolean;
  deleting?: boolean;
  disabled?: boolean;
  onDelete?: (id: string) => void;
}

export function ActivityRow({
  event,
  showIp = false,
  deleting = false,
  disabled = false,
  onDelete,
}: ActivityRowProps) {
  const meta = EVENT_META[event.type] ?? fallbackMeta(event.type);
  const Icon = meta.icon;

  return (
    <div
      className={`grid grid-cols-[auto_1fr] items-center gap-x-3 gap-y-0.5 rounded-lg p-2 hover:bg-muted/50 ${
        showIp ? 'sm:grid-cols-[auto_1fr_auto_auto_auto]' : 'sm:grid-cols-[auto_1fr_auto_auto]'
      }`}
    >
      <span
        className={`flex size-9 items-center justify-center rounded-lg ${
          meta.danger ? 'bg-red-100' : 'bg-muted'
        }`}
      >
        <Icon
          className={`size-4 ${meta.danger ? 'text-red-600' : 'text-muted-foreground'}`}
          aria-hidden
        />
      </span>
      <span className="min-w-0">
        <span className={`block text-sm font-medium ${meta.danger ? 'text-red-600' : ''}`}>
          {meta.label}
        </span>
        {event.detail && (
          <span className="block truncate text-xs text-muted-foreground">{event.detail}</span>
        )}
      </span>
      {showIp && (
        <span className="hidden max-w-40 truncate font-mono text-xs text-muted-foreground sm:block">
          {event.ip || '—'}
        </span>
      )}
      <time
        dateTime={event.createdAt}
        className={
          showIp
            ? 'text-xs text-muted-foreground sm:tabular-nums'
            : 'text-right text-xs text-muted-foreground sm:tabular-nums'
        }
      >
        {fecha(event.createdAt)}
      </time>
      {/* v6.6: los eventos de auditoría (staff sobre esta cuenta) no llevan
          papelera — la API los excluye del borrado propio y la UI lo refleja. */}
      {onDelete && !event.admin && (
        <Button
          variant="ghost"
          size="icon"
          className="size-8 text-muted-foreground hover:text-destructive"
          aria-label={`Eliminar evento del ${fecha(event.createdAt)}`}
          disabled={disabled || deleting}
          onClick={() => onDelete(event.id)}
        >
          {deleting ? (
            <Loader2 className="size-4 animate-spin" aria-hidden />
          ) : (
            <Trash2 className="size-4" aria-hidden />
          )}
        </Button>
      )}
    </div>
  );
}
