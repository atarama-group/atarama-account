// Atarama Account — vista de AUDITORÍA DE ACCIONES DE ADMIN para el staff
// (/panel/admin/auditoria, v6.5; filtros + CSV v6.6). Lista las últimas 150
// mutaciones hechas por el staff desde Admin (las marcadas admin:true en
// ActivityLog): quién, qué, cuándo, desde qué IP y el detalle legible.
// FILTROS combinables (tipo, actor, cuenta afectada, texto del detalle y
// rango de fechas) y EXPORT CSV del listado filtrado — ambos servidos por la
// misma ruta /api/admin/auditoria. Es SOLO LECTURA: un libro de auditoría no
// se edita ni se borra desde la UI (la retención de 365 días — distinta de la
// del historial del usuario — es la que limpia).
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Download, Filter, History, Loader2, Search, ShieldCheck, X } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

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
// los que aún no llegan a marcarse admin:true — se muestran tal cual). La
// lista alimenta el filtro por tipo.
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

interface Filtros {
  tipo: string;
  actor: string;
  cuenta: string;
  q: string;
  desde: string;
  hasta: string;
}

const FILTROS_VACIOS: Filtros = { tipo: '', actor: '', cuenta: '', q: '', desde: '', hasta: '' };

/** Query string de unos filtros (solo los campos con valor); `csv=true` añade
 *  formato=csv para pedir el mismo listado como archivo adjunto. */
function qs(f: Filtros, csv = false): string {
  const p = new URLSearchParams();
  for (const [k, v] of Object.entries(f)) if (v) p.set(k, v);
  if (csv) p.set('formato', 'csv');
  return p.toString();
}

/** Enlace de exportación: la consulta aplicada + formato=csv. Sin filtros la
 *  query queda en formato=csv solo: la API devuelve el listado completo. */
function qsCsv(f: Filtros): string {
  const query = qs(f, true);
  return `/api/admin/auditoria${query ? `?${query}` : ''}`;
}

function fecha(iso: string): string {
  return new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
}

export function AdminAuditView() {
  const [eventos, setEventos] = useState<Evento[] | null>(null);
  const [aplicados, setAplicados] = useState<Filtros>(FILTROS_VACIOS); // enviados al servidor
  const [borrador, setBorrador] = useState<Filtros>(FILTROS_VACIOS); // lo que escribe el operador
  const [cargando, setCargando] = useState(true);

  const cargar = useCallback(async (f: Filtros) => {
    setCargando(true);
    try {
      const query = qs(f);
      const res = await fetch(`/api/admin/auditoria${query ? `?${query}` : ''}`);
      setEventos(res.ok ? (await res.json()).events : []);
    } catch {
      setEventos([]);
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    void cargar(FILTROS_VACIOS);
  }, [cargar]);

  const enviar = (f: Filtros) => {
    setBorrador(f);
    setAplicados(f);
    void cargar(f);
  };

  const campo = (k: keyof Filtros) => ({
    value: borrador[k],
    onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLSelectElement>) =>
      setBorrador((prev) => ({ ...prev, [k]: e.target.value })),
  });

  const hayFiltros = Object.values(aplicados).some(Boolean);

  return (
    <section className="space-y-4">
      <div className="flex items-start gap-3">
        <ShieldCheck className="mt-0.5 size-5 text-primary" aria-hidden />
        <div>
          <h1 className="text-xl font-semibold">Auditoría de acciones de admin</h1>
          <p className="text-sm text-muted-foreground">
            Cada mutación que el staff hace desde Admin queda registrada aquí: quién la hizo, qué
            hizo, cuándo y desde dónde. Solo lectura; estas entradas se conservan{' '}
            <strong>365 días</strong> (el historial íntimo del usuario sigue en 7).
          </p>
        </div>
      </div>

      {/* Filtros combinables: se aplican al enviar (el borrador no dispara
          peticiones a mitad de escritura). El CSV sale de la MISMA consulta. */}
      <form
        className="rounded-lg border bg-muted/20 p-3 sm:p-4"
        onSubmit={(e) => {
          e.preventDefault();
          enviar(borrador);
        }}
      >
        <p className="mb-3 flex items-center gap-1.5 text-sm font-medium">
          <Filter className="size-4 text-muted-foreground" aria-hidden /> Filtros
        </p>
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          <div className="space-y-1">
            <Label htmlFor="aud-tipo">Acción</Label>
            <select
              id="aud-tipo"
              className="w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-primary"
              {...campo('tipo')}
            >
              <option value="">Todas las acciones</option>
              {Object.entries(LABEL).map(([v, l]) => (
                <option key={v} value={v}>
                  {l}
                </option>
              ))}
            </select>
          </div>
          <div className="space-y-1">
            <Label htmlFor="aud-actor">Hecho por (staff)</Label>
            <Input id="aud-actor" placeholder="usuario del staff" autoComplete="off" {...campo('actor')} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="aud-cuenta">Cuenta afectada</Label>
            <Input id="aud-cuenta" placeholder="usuario afectado" autoComplete="off" {...campo('cuenta')} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="aud-q">Buscar en el detalle</Label>
            <Input id="aud-q" placeholder="texto…" autoComplete="off" {...campo('q')} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="aud-desde">Desde</Label>
            <Input id="aud-desde" type="date" {...campo('desde')} />
          </div>
          <div className="space-y-1">
            <Label htmlFor="aud-hasta">Hasta</Label>
            <Input id="aud-hasta" type="date" {...campo('hasta')} />
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <Button type="submit" size="sm" disabled={cargando}>
            <Search className="size-4" aria-hidden /> Filtrar
          </Button>
          <Button
            type="button"
            variant="outline"
            size="sm"
            disabled={cargando}
            onClick={() => enviar(FILTROS_VACIOS)}
          >
            <X className="size-4" aria-hidden /> Limpiar
          </Button>
          <Button variant="outline" size="sm" asChild>
            {/* La MISMA consulta filtrada, en CSV adjunto (servida por la API) */}
            <a href={qsCsv(aplicados)}>
              <Download className="size-4" aria-hidden /> Exportar CSV
            </a>
          </Button>
          {hayFiltros && (
            <span className="text-xs text-muted-foreground">Filtros aplicados al listado.</span>
          )}
        </div>
      </form>

      {cargando ? (
        <p className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" /> Cargando auditoría…
        </p>
      ) : eventos === null || eventos.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          {hayFiltros
            ? 'Ninguna acción coincide con los filtros aplicados.'
            : 'Todavía no hay acciones de admin registradas.'}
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
        <History className="size-3.5" aria-hidden />
        {eventos?.length ?? 0} acciones listadas
        {hayFiltros ? ' con los filtros aplicados' : ' (las más recientes)'} · límite interno: 150 ·
        retención: 365 días.
      </p>
    </section>
  );
}
