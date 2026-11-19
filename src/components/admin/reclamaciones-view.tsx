// Atarama Account — vista del LIBRO DE RECLAMACIONES para el staff
// (owner/admin/support, /panel/admin/reclamaciones). Lista las hojas más
// recientes con su plazo legal marcado (30 días calendario el reclamo, 15 la
// queja) y permite registrar la respuesta formal del proveedor. La
// notificación al consumidor va al correo que dejó en la hoja — el textarea
// recuerda ese paso porque la ley exige notificar, no solo responder.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, ScrollText, Send } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';

interface Hoja {
  id: number;
  nombres: string;
  documento: string;
  domicilio: string;
  telefono: string | null;
  correo: string;
  servicio: string;
  pedidoFecha: string | null;
  montoCents: number | null;
  descripcion: string;
  tipo: 'reclamo' | 'queja';
  estado: 'pendiente' | 'respondido';
  respuesta: string | null;
  respondedAt: string | null;
  respondedBy: string | null;
  createdAt: string;
}

const PLAZO_DIAS: Record<string, number> = { reclamo: 30, queja: 15 };

// Días calendario que quedan (o pasaron) desde la presentación.
function diasDesde(iso: string): number {
  const dias = Math.floor((Date.now() - new Date(iso).getTime()) / 86_400_000);
  return dias;
}

export function AdminReclamacionesView() {
  const [hojas, setHojas] = useState<Hoja[] | null>(null);
  const [openId, setOpenId] = useState<number | null>(null);
  const [respuesta, setRespuesta] = useState('');
  const [busy, setBusy] = useState(false);
  const { toast } = useToast();

  const cargar = useCallback(async () => {
    const res = await fetch('/api/admin/reclamaciones');
    if (res.ok) setHojas((await res.json()).hojas);
    else setHojas([]);
  }, []);

  useEffect(() => {
    cargar();
  }, [cargar]);

  const responder = async (id: number) => {
    setBusy(true);
    try {
      const res = await fetch('/api/admin/reclamaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id, respuesta }),
      });
      const data = await res.json();
      if (!res.ok) {
        toast({ title: 'No se pudo responder', description: data.error, variant: 'destructive' });
        return;
      }
      toast({ title: `Libro N.º ${id} respondido`, description: 'Notifica la respuesta al correo del consumidor.' });
      await cargar().catch(() => undefined); // refrescar la lista es cosmético
      setOpenId(null);
      setRespuesta('');
    } catch {
      // Fallo de red: el borrador se CONSERVA (no se pierde lo escrito) y el
      // botón vuelve — la respuesta no se envió.
      toast({
        title: 'Error de conexión',
        description: 'Tu respuesta NO fue enviada. El borrador sigue aquí para reintentar.',
        variant: 'destructive',
      });
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Libro de Reclamaciones</h1>
        <p className="text-sm text-muted-foreground">
          Hojas del libro virtual (D.S. 011-2011-PCM). Respuesta máxima: 30 días calendario el
          reclamo, 15 la queja. Responder aquí NO notifica: envía también la respuesta al correo
          de la hoja.
        </p>
      </div>

      {!hojas ? (
        <div className="flex items-center gap-2 text-sm text-muted-foreground">
          <Loader2 className="size-4 animate-spin" aria-hidden /> Cargando el libro…
        </div>
      ) : hojas.length === 0 ? (
        <div className="rounded-xl border border-dashed p-8 text-center">
          <ScrollText className="mx-auto size-8 text-muted-foreground/50" aria-hidden />
          <p className="mt-2 text-sm font-medium">El libro está vacío</p>
          <p className="mt-1 text-sm text-muted-foreground">
            Las hojas aparecen en cuanto un consumidor presenta un reclamo o queja en
            /reclamaciones.
          </p>
        </div>
      ) : (
        <ul className="space-y-2">
          {hojas.map((h) => {
            const dias = diasDesde(h.createdAt);
            const plazo = PLAZO_DIAS[h.tipo] ?? 30;
            const vencido = h.estado === 'pendiente' && dias >= plazo;
            return (
              <li key={h.id}>
                <button
                  type="button"
                  onClick={() => {
                    setOpenId(openId === h.id ? null : h.id);
                    setRespuesta(h.respuesta ?? '');
                  }}
                  className="flex w-full flex-wrap items-center justify-between gap-2 rounded-xl border bg-card p-4 text-left shadow-sm transition hover:border-emerald-600/40"
                >
                  <div className="min-w-0">
                    <p className="truncate text-sm font-semibold">
                      <span className="font-mono">LR-{String(h.id).padStart(6, '0')}</span> · {h.nombres}{' '}
                      <span className="text-muted-foreground">({h.tipo})</span>
                    </p>
                    <p className="text-xs text-muted-foreground">
                      {h.servicio} · {new Date(h.createdAt).toLocaleDateString('es-PE')} ·{' '}
                      {h.estado === 'respondido'
                        ? `respondida por ${h.respondedBy}`
                        : vencido
                          ? `¡PLAZO VENCIDO (${dias}/${plazo} días)!`
                          : `${dias}/${plazo} días transcurridos`}
                    </p>
                  </div>
                  <Badge variant="outline" className={h.estado === 'respondido' ? 'text-emerald-700' : vencido ? 'text-destructive' : 'text-amber-700'}>
                    {h.estado === 'respondido' ? 'respondido' : vencido ? 'vencido' : 'pendiente'}
                  </Badge>
                </button>

                {openId === h.id && (
                  <div className="mt-2 space-y-3 rounded-xl border bg-muted/30 p-4 text-sm">
                    <dl className="grid gap-x-6 gap-y-1 sm:grid-cols-2">
                      <div>
                        <dt className="inline font-semibold">Documento: </dt>
                        <dd className="inline font-mono">{h.documento}</dd>
                      </div>
                      <div>
                        <dt className="inline font-semibold">Correo: </dt>
                        <dd className="inline">{h.correo}</dd>
                      </div>
                      <div>
                        <dt className="inline font-semibold">Teléfono: </dt>
                        <dd className="inline">{h.telefono ?? '—'}</dd>
                      </div>
                      <div>
                        <dt className="inline font-semibold">Domicilio: </dt>
                        <dd className="inline">{h.domicilio}</dd>
                      </div>
                      <div>
                        <dt className="inline font-semibold">Pedido: </dt>
                        <dd className="inline">{h.pedidoFecha ? new Date(h.pedidoFecha).toLocaleDateString('es-PE') : '—'}</dd>
                      </div>
                      <div>
                        <dt className="inline font-semibold">Monto reclamado: </dt>
                        <dd className="inline">{h.montoCents != null ? `S/ ${(h.montoCents / 100).toFixed(2)}` : '—'}</dd>
                      </div>
                    </dl>
                    <p className="whitespace-pre-wrap rounded-lg border bg-background p-3">{h.descripcion}</p>

                    {h.estado === 'respondido' ? (
                      <div className="rounded-lg border border-emerald-300 bg-emerald-50 p-3 text-emerald-900">
                        <p className="font-semibold">
                          Respondida el {new Date(h.respondedAt!).toLocaleString('es-PE')} por {h.respondedBy}
                        </p>
                        <p className="mt-1 whitespace-pre-wrap">{h.respuesta}</p>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <label htmlFor={`lr-resp-${h.id}`} className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
                          Respuesta formal del proveedor
                        </label>
                        <textarea
                          id={`lr-resp-${h.id}`}
                          value={respuesta}
                          onChange={(e) => setRespuesta(e.target.value)}
                          rows={4}
                          maxLength={4000}
                          className="w-full resize-y rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-600"
                          placeholder="La respuesta formal que se anota en el libro y se notifica al consumidor…"
                        />
                        <Button
                          size="sm"
                          onClick={() => responder(h.id)}
                          disabled={busy || respuesta.trim().length < 10}
                        >
                          {busy ? <Loader2 className="size-4 animate-spin" /> : <Send className="size-4" />}
                          Registrar respuesta
                        </Button>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
