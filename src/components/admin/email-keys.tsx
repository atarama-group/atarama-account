// Atarama Account — claves de envío de las apps hermanas: LISTADO read-only.
//
// Desde que existe Admin · Aplicaciones, las claves NO se crean ni revocan
// aquí: cada app registrada recibe SU clave automáticamente (revocar la app
// revoca la clave). Este card queda como visor para owner/admins; el alta y
// la revocación viven en Aplicaciones (solo owner).
'use client';

import { useCallback, useEffect, useState } from 'react';
import { KeyRound } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Skeleton } from '@/components/ui/skeleton';

interface KeyRow {
  id: string;
  name: string;
  keyPrefix: string;
  createdBy: string;
  lastUsedAt: string | null;
  revokedAt: string | null;
  createdAt: string;
}

const fecha = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '—';

export function EmailKeysCard() {
  const [keys, setKeys] = useState<KeyRow[] | null>(null);

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/email/keys');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setKeys(data.keys);
    } catch {
      setKeys([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100">
          <KeyRound className="size-5 text-indigo-700" aria-hidden />
        </span>
        <div>
          <h2 className="font-semibold leading-tight">Claves de envío de las apps</h2>
          <p className="text-sm text-muted-foreground">
            Cada app del grupo envía su correo con{' '}
            <code className="rounded bg-muted px-1 font-mono text-xs">Authorization: Bearer atma_…</code>{' '}
            contra <code className="rounded bg-muted px-1 font-mono text-xs">POST /api/email/send</code>.
            Las claves se generan y se revocan desde{' '}
            <strong>Aplicaciones</strong> al registrar cada app (solo owner); aquí se consultan.
          </p>
        </div>
      </div>

      {keys === null && (
        <div className="mt-4 space-y-2">
          <Skeleton className="h-10 rounded-lg" />
          <Skeleton className="h-10 rounded-lg" />
        </div>
      )}

      {keys !== null && keys.length === 0 && (
        <p className="mt-4 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Todavía no hay claves: se crean automáticamente al registrar una app en Aplicaciones.
        </p>
      )}

      {keys !== null && keys.length > 0 && (
        <ul className="mt-4 space-y-2">
          {keys.map((k) => (
            <li
              key={k.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 rounded-lg border px-3 py-2"
            >
              <div className="min-w-0">
                <p className="flex items-center gap-2 text-sm font-medium">
                  {k.name}
                  {k.revokedAt ? (
                    <Badge variant="secondary">Revocada</Badge>
                  ) : (
                    <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Activa</Badge>
                  )}
                </p>
                <p className="truncate font-mono text-xs text-muted-foreground">
                  {k.keyPrefix}•••••••• · creada {fecha(k.createdAt)}
                  {!k.revokedAt && ` · último uso ${fecha(k.lastUsedAt)}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
