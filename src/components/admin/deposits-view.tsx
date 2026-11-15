// Atarama Account — Admin · Depósitos: la cola de comprobantes de recarga
// EXTERNA (Yape/Plin al número del grupo). El owner y los admins ven cada
// comprobante (la foto se sirve por el endpoint de imagen, solo staff), el
// usuario que lo subió y su descripción; DECIDEN: acreditar el monto que
// verifiquen (input en soles) o rechazar sin abonar nada. La acreditación la
// hace el servidor por el LIBRO y de forma idempotente — una segunda revisión
// del mismo ticket responde 409 y no toca el saldo.
'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  BadgeCheck,
  CircleX,
  Clock,
  ExternalLink,
  Loader2,
  RefreshCw,
  ReceiptText,
} from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { Badge } from '@/components/ui/badge';
import { useToast } from '@/hooks/use-toast';
import { StepUpField, useActorTwoFa } from '@/components/account/step-up-field';
import { RoleBadge } from '@/components/account/role-badge';

interface DepositRow {
  id: string;
  description: string;
  status: string;
  amountCents: number | null;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
  username: string;
  role: string;
  email: string | null;
}

interface DepositsPayload {
  counts: { pending: number; accepted: number; rejected: number };
  pending: DepositRow[];
  reviewed: DepositRow[];
}

const soles = (cents: number) => `S/ ${(cents / 100).toFixed(2)}`;
const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

/** «19.9» → 1990; null si el monto no es limpio. El servidor vuelve a validar. */
const aCents = (v: string): number | null => {
  const t = v.trim().replace(',', '.');
  if (!/^\d+(\.\d{1,2})?$/.test(t)) return null;
  const cents = Math.round((Number(t) + Number.EPSILON) * 100);
  return cents >= 1 && cents <= 500_000 ? cents : null;
};

export function AdminDepositsView() {
  const { toast } = useToast();
  const [data, setData] = useState<DepositsPayload | null>(null);
  const [error, setError] = useState(false);
  const [busyId, setBusyId] = useState<string | null>(null);
  const [amounts, setAmounts] = useState<Record<string, string>>({}); // ticket → soles
  const [code, setCode] = useState(''); // step-up (solo si el ACTOR tiene 2FA)
  const twoFa = useActorTwoFa(true); // vista siempre montada

  const load = useCallback(async () => {
    setError(false);
    try {
      const res = await fetch('/api/admin/deposits');
      if (!res.ok) throw new Error();
      setData((await res.json()) as DepositsPayload);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const decidir = async (row: DepositRow, decision: 'accept' | 'reject') => {
    const payload: Record<string, string | number> = { decision };
    if (decision === 'accept') {
      const cents = aCents(amounts[row.id] ?? '');
      if (cents === null) {
        toast({
          title: 'Monto inválido',
          description: 'Escribe el monto a acreditar en soles, p. ej. 20 o 9.85 (S/ 1 a S/ 5 000).',
          variant: 'destructive',
        });
        return;
      }
      payload.amountCents = cents;
    } else if (!window.confirm('¿Rechazar este comprobante? El usuario lo verá rechazado y no se acredita nada.')) {
      return;
    }
    // Step-up del actor: mover dinero con 2FA activa exige el segundo factor.
    if (twoFa === true) {
      if (code.trim().length < 6) {
        toast({
          title: 'Falta el código de verificación',
          description:
            'Tu cuenta tiene 2FA: escribe los 6 dígitos de tu app autenticadora (o un código de recuperación).',
          variant: 'destructive',
        });
        return;
      }
      payload.code = code.trim();
    }
    setBusyId(row.id);
    try {
      const res = await fetch(`/api/admin/deposits/${row.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: res.status === 409 ? 'Ya estaba revisado' : 'No se pudo revisar',
          description: result.error ?? 'Otro staff lo adelantó. Actualiza la lista.',
          variant: 'destructive',
        });
        await load();
        return;
      }
      toast({
        title: decision === 'accept' ? `Acreditados ${soles(result.amountCents ?? 0)}` : 'Comprobante rechazado',
        description:
          decision === 'accept'
            ? `El saldo de @${row.username} ahora es ${soles(result.balanceCents ?? 0)}.`
            : `@${row.username} verá el rechazo en su panel; no se abonó nada.`,
      });
      setAmounts((a) => ({ ...a, [row.id]: '' }));
      await load();
    } catch {
      toast({ title: 'Error de conexión', description: 'Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusyId(null);
    }
  };

  const counts = data?.counts;
  const pending = data?.pending ?? [];
  const reviewed = data?.reviewed ?? [];

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Depósitos externos</h1>
          <p className="text-sm text-muted-foreground">
            Comprobantes Yape/Plin que subieron los usuarios: verifica la foto y acredita el monto
            real, o recházalo.
          </p>
        </div>
        <Button variant="ghost" size="sm" onClick={() => void load()}>
          <RefreshCw className="size-4" aria-hidden />
          Actualizar
        </Button>
      </div>

      {/* Contadores de la cola */}
      <div className="grid grid-cols-3 gap-3">
        {[
          { label: 'En revisión', value: counts?.pending, icon: Clock, cls: 'text-sky-700' },
          { label: 'Aceptados', value: counts?.accepted, icon: BadgeCheck, cls: 'text-emerald-700' },
          { label: 'Rechazados', value: counts?.rejected, icon: CircleX, cls: 'text-red-700' },
        ].map(({ label, value, icon: Icon, cls }) => (
          <div key={label} className="rounded-xl border bg-card p-4 shadow-sm">
            <div className="flex items-center gap-2 text-sm text-muted-foreground">
              <Icon className={`size-4 ${cls}`} aria-hidden />
              {label}
            </div>
            <p className={`mt-1 text-2xl font-bold tabular-nums ${cls}`}>
              {error ? '—' : (value ?? '…')}
            </p>
          </div>
        ))}
      </div>

      {/* Cola de pendientes: lo que hay que mirar HOY */}
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <h2 className="pb-3 text-sm font-semibold uppercase tracking-wide text-muted-foreground/70">
          En revisión — del que más espera al más nuevo
        </h2>
        {/* Step-up: acreditar o rechazar dinero con 2FA activa pide código */}
        {twoFa === true && pending.length > 0 && (
          <div className="mb-3 rounded-lg border border-sky-200 bg-sky-50/50 p-3">
            <StepUpField
              id="stepup-deposits"
              value={code}
              onChange={setCode}
              context="Para acreditar o rechazar comprobantes"
            />
          </div>
        )}
        {data === null && !error &&
          [0, 1].map((i) => <Skeleton key={i} className="mb-2 h-24 rounded-lg" />)}
        {error && data === null && (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            No se pudo cargar la cola.
          </p>
        )}
        {data !== null && pending.length === 0 && (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Nada pendiente: no hay comprobantes esperando revisión.
          </p>
        )}
        <div className="grid gap-3">
          {pending.map((row) => (
            <div key={row.id} className="rounded-lg border p-4">
              <div className="flex flex-wrap items-center gap-2">
                <ReceiptText className="size-4 text-sky-700" aria-hidden />
                <span className="font-semibold">{row.username}</span>
                <RoleBadge role={row.role} />
                <span className="text-xs text-muted-foreground">subió {fecha(row.createdAt)}</span>
                <Badge variant="outline" className="gap-1 text-sky-700">
                  <Clock className="size-3" aria-hidden /> En revisión
                </Badge>
              </div>
              <p className="mt-1.5 text-sm text-muted-foreground">
                {row.description || '(sin descripción)'}
              </p>
              <div className="mt-3 flex flex-wrap items-end gap-3">
                <Button variant="outline" size="sm" asChild>
                  <a
                    href={`/api/admin/deposits/${row.id}/image`}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    <ExternalLink className="size-4" aria-hidden />
                    Ver comprobante
                  </a>
                </Button>
                <div className="grid gap-1">
                  <Label htmlFor={`amount-${row.id}`} className="text-xs text-muted-foreground">
                    Monto verificado a acreditar (S/ 1 – S/ 5 000)
                  </Label>
                  <div className="flex flex-wrap items-center gap-2">
                    <Input
                      id={`amount-${row.id}`}
                      inputMode="decimal"
                      placeholder="p. ej. 20.00"
                      value={amounts[row.id] ?? ''}
                      onChange={(e) => setAmounts((a) => ({ ...a, [row.id]: e.target.value }))}
                      className="w-36"
                      maxLength={9}
                      autoComplete="off"
                    />
                    <Button
                      size="sm"
                      disabled={busyId !== null || aCents(amounts[row.id] ?? '') === null}
                      onClick={() => void decidir(row, 'accept')}
                    >
                      {busyId === row.id ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : (
                        <BadgeCheck className="size-4" aria-hidden />
                      )}
                      Acreditar
                    </Button>
                    <Button
                      size="sm"
                      variant="outline"
                      disabled={busyId !== null}
                      onClick={() => void decidir(row, 'reject')}
                    >
                      <CircleX className="size-4" aria-hidden />
                      Rechazar
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          ))}
        </div>
      </div>

      {/* Revisados: la auditoría de decisiones */}
      <div className="rounded-xl border bg-card p-6 shadow-sm">
        <h2 className="pb-2 text-sm font-semibold uppercase tracking-wide text-muted-foreground/70">
          Últimos revisados
        </h2>
        {data !== null && reviewed.length === 0 && (
          <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
            Todavía no se ha revisado ningún comprobante.
          </p>
        )}
        <div className="grid gap-1.5">
          {reviewed.map((row) => (
            <div
              key={row.id}
              className="grid grid-cols-[auto_1fr_auto] items-center gap-x-3 rounded-lg border border-transparent px-2 py-1.5 text-sm transition-colors hover:bg-muted/50"
            >
              {row.status === 'accepted' ? (
                <BadgeCheck className="size-5 text-emerald-600" aria-hidden />
              ) : (
                <CircleX className="size-5 text-red-600" aria-hidden />
              )}
              <div className="min-w-0">
                <p className="truncate font-medium">
                  {row.username}
                  {row.status === 'accepted' && row.amountCents !== null && (
                    <span className="text-emerald-700"> · {soles(row.amountCents)}</span>
                  )}
                </p>
                <p className="truncate text-xs text-muted-foreground">
                  Revisado por @{row.reviewedBy ?? '—'} · {fecha(row.reviewedAt ?? row.createdAt)}
                  {row.description ? ` · ${row.description}` : ''}
                </p>
              </div>
              <Badge variant="outline" className={row.status === 'accepted' ? 'text-emerald-700' : 'text-red-700'}>
                {row.status === 'accepted' ? 'Aceptado' : 'Rechazado'}
              </Badge>
            </div>
          ))}
        </div>
      </div>
    </div>
  );
}
