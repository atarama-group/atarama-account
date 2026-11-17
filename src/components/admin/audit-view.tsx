// Atarama Account — vista de AUDITORÍA DE ACCIONES DE ADMIN para el staff
// (/panel/admin/auditoria, v6.5). Lista las últimas 150 mutaciones hechas por
// el staff desde Admin (las marcadas admin:true en ActivityLog): quién, qué,
// cuándo, desde qué IP y el detalle legible. Es SOLO LECTURA: un libro de
// auditoría no se edita ni se borra desde la UI (la retención de 7 días —
// misma política de privacidad que todo el historial — es la que limpia).
'use client';

import { useCallback, useEffect, useState } from 'react';
import { History, Loader2, ShieldCheck } from 'lucide-react';
import { Badge } from '@/components/ui/badge';

interface Evento {
  id: string;
  type: string;
  detail: string;
  ip: string;
  createdAt: string;
  actor: string;
  target: string;
}

// Etiquetas legibles de cada tipo de evento admin (los tipos sin etiqueta son
// los que aún no llegan a marcarse admin:true — se muestran tal cual).
const LABEL: Record<string, string> = {
  role_changed: 'Cambio de rol',
  account_suspended: 'Cuenta suspendida',
  account_unsuspended: 'Cuenta reactivada',
  session_revoked: 'Sesión cerrada (staff)',
  email_config: 'Configuración de email',
  email_key: 'Clave de envío',
  email_send: 'Envío de correo',
  oidc_app: 'App hermana',
  payment_config: 'Configuración de pagos',
  payment_create: 'Enlace de pago',
  credit_deposit: 'Revisión de depósito',
  reclamacion_respondida: 'Reclamación respondida',
  ticket_reply: 'Respuesta de soporte',
  ticket_closed: 'Ticket finalizado',
};

function fecha(iso: string): string {
  return new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
}

export function AdminAuditView() {
  const [eventos, setEventos] = useState<Evento[] | null>(null);

  const cargar = useCallback(async () => {
    const res = await fetch('/api/admin/auditoria');
    if (res.ok) setEventos((await res.json()).events);
    else setEventos([]);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  return (
    <section className="space-y-4">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-5 text-primary" aria-hidden />
        <div>
          <h1 className="text-xl font-semibold">Auditoría de acciones de admin</h1>
          <p className="text-sm text-muted-foreground">
            Cada mutación que el staff hace desde Admin queda registrada aquí: quién la hizo, qué
            hizo, cuándo y desde dónde. Solo lectura; los eventos se conservan los últimos 7 días
            (misma política de privacidad del historial).
          </p>
        </div>
      </div>

      {eventos === null ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Cargando auditoría…
        </p>
      ) : eventos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          Todavía no hay acciones de admin registradas en los últimos 7 días.
        </p>
      ) : (
        <div className="overflow-x-auto rounded-lg border">
          <table className="w-full text-sm">
            <thead>
              <tr className="border-b bg-muted/40 text-left text-muted-foreground">
                <th className="px-3 py-2 font-medium">Fecha</th>
                <th className="px-3 py-2 font-medium">Hecho por</th>
                <th className="px-3 py-2 font-medium">Cuenta afectada</th>
                <th className="px-3 py-2 font-medium">Acción</th>
                <th className="px-3 py-2 font-medium">Detalle</th>
                <th className="px-3 py-2 font-medium">IP</th>
              </tr>
            </thead>
            <tbody>
              {eventos.map((e) => (
                <tr key={e.id} className="border-b last:border-b-0 align-top">
                  <td className="whitespace-nowrap px-3 py-2 text-muted-foreground">{fecha(e.createdAt)}</td>
                  <td className="px-3 py-2 font-medium">{e.actor || '—'}</td>
                  <td className="px-3 py-2 text-muted-foreground">{e.target || '—'}</td>
                  <td className="px-3 py-2">
                    <Badge variant="secondary">{LABEL[e.type] ?? e.type}</Badge>
                  </td>
                  <td className="max-w-96 px-3 py-2 text-muted-foreground">{e.detail || '—'}</td>
                  <td className="whitespace-nowrap px-3 py-2 font-mono text-xs text-muted-foreground">{e.ip || '—'}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
      <p className="flex items-center gap-1.5 text-xs text-muted-foreground">
        <History className="size-3.5" aria-hidden /> Últimas {eventos?.length ?? 0} acciones de los
        últimos 7 días (límite interno: 150).
      </p>
    </section>
  );
}
