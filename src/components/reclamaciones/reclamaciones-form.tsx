// Atarama Account — formulario PÚBLICO del Libro de Reclamaciones (cliente).
// Campos exactos del art. 5 del Reglamento (D.S. 011-2011-PCM): consumidor
// (nombre, domicilio, documento, teléfono, correo), producto/servicio y fecha
// del pedido, monto reclamado si aplica, descripción del hecho y TIPO
// (reclamo | queja). El "reemplazo de la firma" que exige el libro virtual es
// la constancia: código correlativo + fecha + correo verificado del
// presentante. Los errores del servidor se muestran inline (el mensaje de
// parseBody ya es legible).
'use client';

import { useState } from 'react';
import { Loader2, ScrollText } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

interface Constancia {
  codigo: number;
  fecha: string;
  tipo: string;
  plazoDias: number;
}

const FIELD =
  'mt-1.5 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-600';

export function ReclamacionesForm() {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [constancia, setConstancia] = useState<Constancia | null>(null);

  const submit = async (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setError(null);
    setBusy(true);
    const f = new FormData(event.currentTarget);
    try {
      const res = await fetch('/api/reclamaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          nombres: f.get('nombres'),
          documento: f.get('documento'),
          domicilio: f.get('domicilio'),
          telefono: f.get('telefono') || undefined,
          correo: f.get('correo'),
          servicio: f.get('servicio'),
          pedidoFecha: f.get('pedidoFecha') || undefined,
          monto: f.get('monto') || undefined,
          descripcion: f.get('descripcion'),
          tipo: f.get('tipo'),
        }),
      });
      const data = await res.json();
      if (!res.ok) {
        setError(data.error ?? 'No se pudo registrar tu reclamación. Inténtalo de nuevo.');
        return;
      }
      setConstancia(data);
    } catch {
      setError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(false);
    }
  };

  if (constancia) {
    return (
      <div className="mt-6 rounded-xl border border-emerald-300 bg-emerald-50 p-5 text-emerald-900">
        <h3 className="flex items-center gap-2 text-lg font-bold">
          <ScrollText className="size-5" aria-hidden />
          Constancia de presentación
        </h3>
        <p className="mt-2 text-sm">
          Tu {constancia.tipo} quedó registrada en el Libro de Reclamaciones. Guarda esta
          constancia:
        </p>
        <dl className="mt-3 grid gap-1 text-sm">
          <div>
            <dt className="inline font-semibold">Código de presentación: </dt>
            <dd className="inline font-mono text-base font-bold">LR-{String(constancia.codigo).padStart(6, '0')}</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Fecha: </dt>
            <dd className="inline">{new Date(constancia.fecha).toLocaleString('es-PE')}</dd>
          </div>
          <div>
            <dt className="inline font-semibold">Plazo de respuesta: </dt>
            <dd className="inline">{constancia.plazoDias} días calendario</dd>
          </div>
        </dl>
        <p className="mt-3 text-sm">
          Evaluaremos el caso y te notificaremos la respuesta formal al correo que dejaste.
        </p>
      </div>
    );
  }

  return (
    <form onSubmit={submit} className="mt-4 space-y-4 rounded-xl border p-4 sm:p-5">
      {error && (
        <p className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-sm text-destructive">
          {error}
        </p>
      )}

      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">1. Tus datos (consumidor)</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="lr-nombres">Nombres y apellidos</Label>
            <Input id="lr-nombres" name="nombres" required maxLength={120} className={FIELD} />
          </div>
          <div>
            <Label htmlFor="lr-documento">Documento (DNI, carnet de extranjería o RUC)</Label>
            <Input id="lr-documento" name="documento" required minLength={8} maxLength={20} className={FIELD} />
          </div>
          <div>
            <Label htmlFor="lr-telefono">Teléfono (opcional)</Label>
            <Input id="lr-telefono" name="telefono" maxLength={20} className={FIELD} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="lr-domicilio">Domicilio</Label>
            <Input id="lr-domicilio" name="domicilio" required maxLength={200} className={FIELD} />
          </div>
          <div className="sm:col-span-2">
            <Label htmlFor="lr-correo">Correo electrónico (ahí llega la respuesta)</Label>
            <Input id="lr-correo" name="correo" type="email" required maxLength={254} className={FIELD} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">2. El producto o servicio</legend>
        <div className="grid gap-3 sm:grid-cols-2">
          <div className="sm:col-span-2">
            <Label htmlFor="lr-servicio">Producto o servicio contratado</Label>
            <Input
              id="lr-servicio"
              name="servicio"
              required
              maxLength={200}
              placeholder="Ej.: recarga de créditos vía Yape"
              className={FIELD}
            />
          </div>
          <div>
            <Label htmlFor="lr-pedidoFecha">Fecha del pedido o compra (si la recuerdas)</Label>
            <Input id="lr-pedidoFecha" name="pedidoFecha" type="date" className={FIELD} />
          </div>
          <div>
            <Label htmlFor="lr-monto">Monto reclamado en soles (si aplica)</Label>
            <Input id="lr-monto" name="monto" inputMode="decimal" placeholder="50.00" className={FIELD} />
          </div>
        </div>
      </fieldset>

      <fieldset className="space-y-1">
        <legend className="text-sm font-semibold">3. Tu caso</legend>
        <div>
          <Label htmlFor="lr-tipo">Tipo de reclamación</Label>
          <select
            id="lr-tipo"
            name="tipo"
            required
            defaultValue="reclamo"
            className="mt-1.5 w-full rounded-lg border bg-background px-3 py-2 text-sm outline-none focus:ring-2 focus:ring-emerald-600"
          >
            <option value="reclamo">Reclamo — disconformidad con el producto o servicio</option>
            <option value="queja">Queja — disconformidad con la atención al público</option>
          </select>
        </div>
        <div>
          <Label htmlFor="lr-descripcion">Descripción del hecho</Label>
          <textarea
            id="lr-descripcion"
            name="descripcion"
            required
            minLength={20}
            maxLength={4000}
            rows={5}
            className={`${FIELD} resize-y`}
            placeholder="Cuenta qué pasó, cuándo y qué esperas que se corrija."
          />
        </div>
      </fieldset>

      <p className="text-xs text-muted-foreground">
        Al enviar, tus datos entran al Libro de Reclamaciones y se tratan solo para responder tu
        caso (la Política de privacidad lo detalla).
      </p>
      <Button type="submit" className="w-full" disabled={busy}>
        {busy ? <Loader2 className="size-4 animate-spin" /> : <ScrollText className="size-4" />}
        {busy ? 'Registrando…' : 'Presentar en el Libro de Reclamaciones'}
      </Button>
    </form>
  );
}
