// Atarama Account — pestaña «Mis créditos»: el saldo de la moneda interna del
// grupo (soles), el botón de recarga (MercadoPago cobra en soles y se abona
// el NETO tras su comisión) y el historial completo de recargas y gastos de
// TODAS las apps del grupo. Debajo de Historial en la barra lateral.
'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BadgeCheck,
  Clock,
  Coins,
  CircleX,
  AlertTriangle,
  RotateCcw,
  RefreshCw,
  Wallet,
  Smartphone,
  ImageUp,
  Loader2,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { useToast } from '@/hooks/use-toast';

interface CreditTx {
  id: string;
  type: 'recharge' | 'spend' | string;
  status: 'pending' | 'confirmed' | 'failed' | string;
  amountCents: number;
  requestedCents: number | null;
  sourceApp: string;
  detail: string;
  createdAt: string;
  confirmedAt: string | null;
}

const soles = (cents: number) => `S/ ${(cents / 100).toFixed(2)}`;
const PRESETS = [5, 10, 20, 50];

interface DepositRow {
  id: string;
  status: 'pending' | 'accepted' | 'rejected' | string;
  amountCents: number | null;
  description: string;
  createdAt: string;
}

export function CreditsView() {
  const { toast } = useToast();
  const [balanceCents, setBalanceCents] = useState<number | null>(null);
  const [transactions, setTransactions] = useState<CreditTx[] | null>(null);
  const [error, setError] = useState(false);
  const [rechargeOpen, setRechargeOpen] = useState(false);
  const [customAmount, setCustomAmount] = useState('');
  const [busyTx, setBusyTx] = useState<string | null>(null); // verificar de una fila
  const [pagando, setPagando] = useState(false); // recarga en vuelo: los 5 botones se ocupan
  // Recarga EXTERNA (Yape/Plin): aparece solo si el owner configuró el número.
  const [depEnabled, setDepEnabled] = useState(false);
  const [depPhone, setDepPhone] = useState('');
  const [deposits, setDeposits] = useState<DepositRow[] | null>(null);
  const [depFile, setDepFile] = useState<File | null>(null);
  const [depDesc, setDepDesc] = useState('');
  const [depBusy, setDepBusy] = useState(false);

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/credits');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setBalanceCents(data.balanceCents as number);
      setTransactions(data.transactions as CreditTx[]);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  // Config + MIS comprobantes externos: si el owner no configuró el número,
  // la sección entera ni aparece (enabled=false viene del servidor).
  const loadDeposits = useCallback(async () => {
    try {
      const res = await fetch('/api/credits/deposits');
      if (!res.ok) return;
      const d = await res.json();
      setDepEnabled(Boolean(d.enabled));
      setDepPhone((d.phone as string) ?? '');
      setDeposits((d.deposits ?? []) as DepositRow[]);
    } catch {
      // sin red: la sección queda oculta, sin romper la pestaña
    }
  }, []);

  useEffect(() => {
    void loadDeposits();
  }, [loadDeposits]);

  const subirComprobante = async () => {
    if (!depFile) return;
    if (depFile.size > 5_000_000) {
      toast({
        title: 'Foto demasiado grande',
        description: 'La foto del comprobante debe pesar menos de 5 MB.',
        variant: 'destructive',
      });
      return;
    }
    setDepBusy(true);
    try {
      const form = new FormData();
      form.append('image', depFile);
      form.append('description', depDesc.trim());
      const res = await fetch('/api/credits/deposits', { method: 'POST', body: form });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: 'No se pudo subir el comprobante',
          description: data.error ?? 'Inténtalo de nuevo en un momento.',
          variant: 'destructive',
        });
        return;
      }
      toast({
        title: 'Comprobante enviado',
        description: 'Quedó «En revisión»: cuando el staff lo apruebe verás los créditos aquí.',
      });
      setDepFile(null);
      setDepDesc('');
      const el = document.getElementById('deposit-file') as HTMLInputElement | null;
      if (el) el.value = '';
      await Promise.all([loadDeposits(), load()]);
    } catch {
      toast({ title: 'Error de red', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setDepBusy(false);
    }
  };

  const recargar = async (amount: number) => {
    if (pagando) return; // un pago a la vez: doble clic = dos cobros de MercadoPago
    setPagando(true);
    try {
      const res = await fetch('/api/credits/recharge', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ amount }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.url) {
        toast({
          title: 'No se pudo crear la recarga',
          description: data.error ?? 'Inténtalo de nuevo en un momento.',
        });
        return;
      }
      setRechargeOpen(false);
      setCustomAmount('');
      window.open(data.url as string, '_blank', 'noopener');
      toast({
        title: 'Sigue el pago en MercadoPago',
        description:
          'Se acredita el NETO que deposita tras su comisión; si no entra solo, usa «Verificar» en la fila pendiente.',
      });
      await load();
    } catch {
      toast({ title: 'Error de red', description: 'Inténtalo de nuevo.' });
    } finally {
      setPagando(false);
    }
  };

  const verificar = async (transactionId: string) => {
    setBusyTx(transactionId);
    try {
      const res = await fetch('/api/credits/verify', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ transactionId }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: 'No se pudo verificar',
          description: data.error ?? 'Inténtalo de nuevo.',
        });
        return;
      }
      if (data.status === 'confirmed') {
        toast({
          title: `+ ${soles(Math.round((data.credited ?? 0) * 100))} acreditados`,
          description: `Tu saldo ahora es ${soles(Math.round((data.balance ?? 0) * 100))}.`,
        });
      } else if (data.status === 'rejected') {
        toast({
          title: 'Pago rechazado por MercadoPago',
          description: 'La recarga quedó marcada como fallida.',
        });
      } else {
        toast({
          title: 'Aún no hay pago confirmado',
          description: 'Si ya pagaste, MercadoPago puede tardar unos minutos en registrarlo.',
        });
      }
      await load();
    } catch {
      toast({
        title: 'Error de red',
        description: 'No pudimos consultar el pago. Inténtalo de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setBusyTx(null);
    }
  };

  const submitCustom = () => {
    const amount = Number(customAmount.replace(',', '.'));
    // El mismo rango que promete el rótulo y que el server valida: fallar
    // aquí es gratis, que lo rechace el server es una recarga fantasma.
    if (!Number.isFinite(amount) || amount < 1 || amount > 5000) {
      toast({ title: 'Importe inválido', description: 'Escribe un monto entre S/ 1 y S/ 5 000, p. ej. 10 o 19.99' });
      return;
    }
    void recargar(amount);
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Mis créditos</h1>
          <p className="text-sm text-muted-foreground">
            Tu moneda del grupo: sirve en todas las apps y se recarga en soles con MercadoPago.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4" aria-hidden />
          Actualizar
        </Button>
      </div>

      {/* Saldo + recarga */}
      <div className="flex flex-wrap items-center justify-between gap-4 rounded-xl border bg-card p-6 shadow-sm">
        <div className="flex items-center gap-4">
          <div className="flex size-12 items-center justify-center rounded-full bg-amber-100 text-amber-700">
            <Wallet className="size-6" aria-hidden />
          </div>
          <div>
            <p className="text-sm text-muted-foreground">Saldo disponible</p>
            {balanceCents === null && !error ? (
              <Skeleton className="mt-1 h-8 w-32" />
            ) : (
              <p className="text-3xl font-bold tracking-tight">
                {error ? '—' : soles(balanceCents ?? 0)}
              </p>
            )}
          </div>
        </div>
        {balanceCents !== null && balanceCents < 0 && (
          <div className="flex items-start gap-2.5 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-900">
            <AlertTriangle className="mt-0.5 size-4 shrink-0 text-red-600" aria-hidden />
            <p>
              <strong>Saldo negativo:</strong> el dinero de una recarga volvió a MercadoPago y sus
              créditos fueron revertidos (política de no-reembolso). Tus gastos quedan bloqueados
              hasta recargar y volver a saldo positivo.
            </p>
          </div>
        )}
        <Button onClick={() => setRechargeOpen(true)} disabled={error}>
          <Coins className="size-4" aria-hidden />
          Comprar créditos
        </Button>
      </div>

      {/* Transparencia de la comisión: el usuario sabe qué entra y por qué */}
      <div className="flex items-start gap-2.5 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <Coins className="mt-0.5 size-4 shrink-0 text-amber-600" aria-hidden />
        <p>
          Al recargar, MercadoPago descuenta su comisión por transacción: se acreditan los{' '}
          <strong>soles netos que deposita</strong> (p. ej., si recargas S/ 10 y el depósito neto es
          S/ 9.85, tu saldo sube exactamente S/ 9.85). Los gastos de las apps descuentan el valor
          exacto.
        </p>
      </div>

      {/* Recarga EXTERNA por Yape/Plin (solo si el owner configuró el número
          en el .env): para peruanos que pagan con su app bancaria. El
          comprobante sube a revisión del staff. */}
      {depEnabled && (
        <div className="rounded-xl border bg-card p-6 shadow-sm">
          <h2 className="text-sm font-semibold uppercase tracking-wide text-muted-foreground/70">
            Recarga externa — Yape / Plin (Perú)
          </h2>
          <p className="mt-1.5 text-sm text-muted-foreground">
            ¿Prefieres pagar con tu app peruana? Envía tus soles con Yape o Plin al número del
            grupo, sube la foto del comprobante y un staff la verifica: al aprobarla, los créditos
            entran a tu saldo.
          </p>
          <div className="mt-3 flex items-center gap-3 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3">
            <Smartphone className="size-6 shrink-0 text-emerald-700" aria-hidden />
            <div>
              <p className="text-xs text-emerald-700/80">Número Yape / Plin del grupo</p>
              <p className="text-xl font-bold tracking-widest text-emerald-900">{depPhone}</p>
            </div>
          </div>
          <div className="mt-4 grid gap-3 sm:grid-cols-2">
            <div className="grid gap-1.5">
              <Label htmlFor="deposit-file">Foto del comprobante (JPG, PNG o WEBP · hasta 5 MB)</Label>
              <input
                id="deposit-file"
                type="file"
                accept="image/jpeg,image/png,image/webp"
                onChange={(e) => setDepFile(e.target.files?.[0] ?? null)}
                className="block w-full cursor-pointer rounded-md border border-input bg-transparent px-3 py-2 text-sm shadow-sm file:border-0 file:bg-transparent file:text-sm file:font-medium"
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="deposit-desc">Descripción (opcional, ayuda a verificar)</Label>
              <Input
                id="deposit-desc"
                placeholder="Ej: envié S/ 20 a las 3:15 pm desde mi Yape"
                value={depDesc}
                onChange={(e) => setDepDesc(e.target.value)}
                maxLength={300}
                autoComplete="off"
              />
            </div>
          </div>
          <Button className="mt-4" onClick={() => void subirComprobante()} disabled={!depFile || depBusy}>
            {depBusy ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <ImageUp className="size-4" aria-hidden />
            )}
            {depBusy ? 'Subiendo…' : 'Subir comprobante'}
          </Button>

          {/* El estado de MIS recargas externas: en revisión / aceptada / rechazada */}
          {deposits !== null && deposits.length > 0 && (
            <div className="mt-5 border-t pt-4">
              <h3 className="pb-2 text-xs font-semibold uppercase tracking-wide text-muted-foreground/60">
                Mis recargas externas — cómo va cada una
              </h3>
              <div className="grid gap-1.5">
                {deposits.map((d) => (
                  <div
                    key={d.id}
                    className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 rounded-lg border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-muted/50"
                  >
                    {d.status === 'accepted' ? (
                      <BadgeCheck className="size-5 text-emerald-600" aria-hidden />
                    ) : d.status === 'rejected' ? (
                      <CircleX className="size-5 text-red-600" aria-hidden />
                    ) : (
                      <Clock className="size-5 text-sky-600" aria-hidden />
                    )}
                    <div className="min-w-0">
                      <p className="truncate font-medium">
                        {d.description || 'Comprobante de recarga externa'}
                      </p>
                      <p className="truncate text-xs text-muted-foreground">
                        Subido {new Date(d.createdAt).toLocaleString('es-ES')}
                        {d.status === 'rejected' && ' · no se acreditó nada'}
                      </p>
                    </div>
                    {d.status === 'pending' && (
                      <Badge variant="outline" className="gap-1 text-sky-700">
                        <Clock className="size-3" aria-hidden /> En revisión
                      </Badge>
                    )}
                    {d.status === 'accepted' && (
                      <span className="flex items-center gap-2">
                        {d.amountCents !== null && (
                          <span className="font-semibold text-emerald-700">+ {soles(d.amountCents)}</span>
                        )}
                        <Badge variant="outline" className="gap-1 text-emerald-700">
                          <BadgeCheck className="size-3" aria-hidden /> Aceptada
                        </Badge>
                      </span>
                    )}
                    {d.status === 'rejected' && (
                      <Badge variant="outline" className="gap-1 text-red-700">
                        <CircleX className="size-3" aria-hidden /> Rechazada
                      </Badge>
                    )}
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}

      {/* Historial: recargas y gastos de todas las apps */}
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <h2 className="pb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground/70">
          Historial de créditos — recargas y gastos en todas las apps
        </h2>
        <div className="hidden gap-x-3 px-2 pb-1 text-xs font-semibold uppercase tracking-wide text-muted-foreground/60 sm:grid sm:grid-cols-[auto_1fr_auto_auto_auto]">
          <span className="w-9" aria-hidden />
          <span>Operación</span>
          <span className="text-right">Monto</span>
          <span>Estado</span>
          <span className="w-20 text-right">Acción</span>
        </div>

        <div className="grid gap-1.5">
          {transactions === null &&
            !error &&
            [0, 1, 2].map((i) => <Skeleton key={i} className="h-12 rounded-lg" />)}

          {error && transactions === null && (
            <div className="flex items-center justify-between rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              No se pudieron cargar los créditos.
              <Button variant="outline" size="sm" onClick={() => void load()}>
                <RefreshCw className="size-4" aria-hidden />
                Reintentar
              </Button>
            </div>
          )}

          {transactions?.length === 0 && (
            <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
              Todavía no hay recargas ni gastos. Tus créditos sirven en todas las apps del grupo.
            </p>
          )}

          {transactions?.map((tx) => {
            const isRecharge = tx.type === 'recharge';
            const negative = tx.amountCents < 0;
            const icon =
              tx.type === 'refund' ? RotateCcw : isRecharge ? ArrowDownCircle : ArrowUpCircle;
            const Icon = icon;
            const title =
              tx.type === 'refund'
                ? 'Reversión de recarga — el dinero volvió a MercadoPago'
                : isRecharge
                  ? 'Recarga de créditos'
                  : `Gasto en ${tx.sourceApp || 'una app del grupo'}`;
            // Hallazgo H3 de la auditoría v4: mientras la recarga no está
            // confirmada, amountCents todavía vale 0 (el NETO lo escribe la
            // confirmación) — se muestra el importe SOLICITADO, no un "+ S/ 0.00".
            const shownCents =
              isRecharge && tx.status !== 'confirmed'
                ? Math.abs(tx.requestedCents ?? tx.amountCents)
                : Math.abs(tx.amountCents);
            return (
              <div
                key={tx.id}
                className="grid grid-cols-[auto_1fr] items-center gap-x-3 rounded-lg border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-muted/50 sm:grid-cols-[auto_1fr_auto_auto_auto]"
              >
                <Icon
                  className={`size-5 ${negative ? 'text-amber-600' : 'text-emerald-600'}`}
                  aria-hidden
                />
                <div className="min-w-0">
                  <p className="truncate font-medium">{title}</p>
                  <p className="truncate text-xs text-muted-foreground">
                    {tx.detail || new Date(tx.createdAt).toLocaleString('es-ES')}
                  </p>
                </div>
                <p
                  className={`text-right font-semibold tabular-nums sm:col-span-1 ${
                    negative ? 'text-amber-700' : 'text-emerald-700'
                  }`}
                >
                  {negative ? '−' : '+'} {soles(shownCents)}
                </p>
                <div className="sm:justify-self-center">
                  {tx.status === 'confirmed' && (
                    <Badge variant="outline" className="gap-1 text-emerald-700">
                      <BadgeCheck className="size-3" aria-hidden /> Confirmado
                    </Badge>
                  )}
                  {tx.status === 'pending' && (
                    <Badge variant="outline" className="gap-1 text-sky-700">
                      <Clock className="size-3" aria-hidden /> Pendiente
                    </Badge>
                  )}
                  {tx.status === 'failed' && (
                    <Badge variant="outline" className="gap-1 text-red-700">
                      <CircleX className="size-3" aria-hidden /> Fallida
                    </Badge>
                  )}
                </div>
                <div className="sm:text-right">
                  {isRecharge && tx.status === 'pending' && (
                    <Button
                      variant="outline"
                      size="sm"
                      disabled={busyTx !== null}
                      onClick={() => void verificar(tx.id)}
                    >
                      {busyTx === tx.id ? 'Verificando…' : 'Verificar'}
                    </Button>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>

      {/* Diálogo de recarga: presets + monto libre en soles */}
      <Dialog
        open={rechargeOpen}
        onOpenChange={(o) => {
          if (!o && pagando) return; // no cerrar con un pago a mitad de vuelo
          setRechargeOpen(o);
        }}
      >
        <DialogContent>
          <DialogHeader>
            <DialogTitle>Comprar créditos</DialogTitle>
            <DialogDescription>
              Elige un monto en soles. MercadoPago cobra esa recarga y se acreditan los soles
              netos de tu pago (descontada su comisión).
            </DialogDescription>
          </DialogHeader>
          <div className="grid grid-cols-4 gap-2">
            {PRESETS.map((p) => (
              <Button key={p} variant="outline" onClick={() => void recargar(p)} disabled={pagando}>
                {pagando ? <Loader2 className="size-4 animate-spin" aria-hidden /> : `S/ ${p}`}
              </Button>
            ))}
          </div>
          <div className="grid gap-2">
            <Label htmlFor="credit-amount">Otro monto (S/ 1 a S/ 5 000, hasta 2 decimales)</Label>
            <Input
              id="credit-amount"
              inputMode="decimal"
              placeholder="p. ej. 19.99"
              value={customAmount}
              onChange={(e) => setCustomAmount(e.target.value)}
            />
          </div>
          <DialogFooter>
            <Button variant="outline" onClick={() => setRechargeOpen(false)} disabled={pagando}>
              Cancelar
            </Button>
            <Button onClick={submitCustom} disabled={pagando || !customAmount.trim()}>
              {pagando ? 'Procesando…' : 'Recargar'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
