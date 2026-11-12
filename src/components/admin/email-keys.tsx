// Atarama Account — sección "Aplicaciones" de Admin · Email: las claves con
// las que las DEMÁS apps del grupo llaman a POST /api/email/send (Atarama
// Account es el mailer central; ninguna app hermana configura su propio
// correo). La clave cruda se muestra UNA sola vez al crearla (con botón de
// copiar y aviso); después solo queda el prefijo. Revocar corta el acceso al
// instante. Todo el trabajo real está en /api/admin/email/keys y en
// lib/email/appkeys.ts: aquí solo hay UI.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Ban, Copy, KeyRound, Loader2, Plus } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';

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
  const [creating, setCreating] = useState(false); // diálogo con el nombre
  const [name, setName] = useState('');
  const [busy, setBusy] = useState<'create' | 'revoke' | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [freshKey, setFreshKey] = useState<string | null>(null); // cruda, UNA vez
  const [copied, setCopied] = useState(false);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const { toast } = useToast();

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

  const create = async () => {
    setBusy('create');
    setFieldError(null);
    try {
      const res = await fetch('/api/admin/email/keys', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim() }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.key) {
        setFieldError(data.error ?? 'No se pudo crear la clave.');
        return;
      }
      setKeys(data.keys);
      setFreshKey(data.key);
      setCreating(false);
      setName('');
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (row: KeyRow) => {
    setBusy('revoke');
    try {
      const res = await fetch('/api/admin/email/keys', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ title: 'No se pudo revocar', description: data.error ?? 'Inténtalo de nuevo.' });
        return;
      }
      setKeys(data.keys);
      toast({
        title: 'Clave revocada',
        description: `"${row.name}" ya no puede enviar correo.`,
      });
    } finally {
      setBusy(null);
      setConfirmId(null);
    }
  };

  const copy = async () => {
    if (!freshKey) return;
    try {
      await navigator.clipboard.writeText(freshKey);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // portapapeles bloqueado: la clave sigue visible para copiar a mano
    }
  };

  return (
    <section className="rounded-xl border bg-card p-4 sm:p-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="flex items-start gap-3">
          <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100">
            <KeyRound className="size-5 text-indigo-700" aria-hidden />
          </span>
          <div>
            <h2 className="font-semibold leading-tight">Aplicaciones del grupo</h2>
            <p className="text-sm text-muted-foreground">
              Cada app hermana envía su correo por Atarama Account con una clave
              propia: <code className="rounded bg-muted px-1 font-mono text-xs">POST /api/email/send</code>{' '}
              con <code className="rounded bg-muted px-1 font-mono text-xs">Authorization: Bearer atma_…</code>
            </p>
          </div>
        </div>
        <Button
          size="sm"
          onClick={() => {
            setName('');
            setFieldError(null);
            setCreating(true);
          }}
        >
          <Plus className="size-4" aria-hidden />
          Generar clave
        </Button>
      </div>

      {keys === null && (
        <div className="mt-4 space-y-2">
          <Skeleton className="h-10 rounded-lg" />
          <Skeleton className="h-10 rounded-lg" />
        </div>
      )}

      {keys !== null && keys.length === 0 && (
        <p className="mt-4 rounded-lg border border-dashed p-3 text-sm text-muted-foreground">
          Todavía no hay claves: genera una por cada app que quiera enviar correo.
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
              {!k.revokedAt && (
                <Button
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  disabled={busy !== null}
                  onClick={() => {
                    if (confirmId === k.id) {
                      void revoke(k);
                      return;
                    }
                    setConfirmId(k.id);
                    setTimeout(() => setConfirmId(null), 3000);
                  }}
                >
                  {busy === 'revoke' && confirmId === k.id ? (
                    <Loader2 className="size-4 animate-spin" aria-hidden />
                  ) : (
                    <Ban className="size-4" aria-hidden />
                  )}
                  {confirmId === k.id ? '¿Confirmar?' : 'Revocar'}
                </Button>
              )}
            </li>
          ))}
        </ul>
      )}

      {/* Diálogo de creación: nombre → clave cruda UNA sola vez. */}
      <Dialog open={creating || freshKey !== null} onOpenChange={(o) => {
        if (!o) {
          setCreating(false);
          setFreshKey(null);
          setCopied(false);
        }
      }}>
        {creating && !freshKey && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Nueva clave de envío</DialogTitle>
              <DialogDescription>
                Ponle un nombre que identifique a la app (p. ej. «Tienda Web»).
              </DialogDescription>
            </DialogHeader>
            <div className="space-y-1.5">
              <Label htmlFor="appkey-name">
                Nombre de la app<span className="text-destructive"> *</span>
              </Label>
              <Input
                id="appkey-name"
                value={name}
                placeholder="Tienda Web"
                maxLength={64}
                autoComplete="off"
                disabled={busy !== null}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            {fieldError && (
              <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {fieldError}
              </p>
            )}
            <DialogFooter>
              <Button
                onClick={() => void create()}
                disabled={busy !== null || name.trim().length < 2}
              >
                {busy === 'create' ? (
                  <Loader2 className="size-4 animate-spin" aria-hidden />
                ) : (
                  <KeyRound className="size-4" aria-hidden />
                )}
                Crear clave
              </Button>
            </DialogFooter>
          </DialogContent>
        )}

        {freshKey && (
          <DialogContent className="sm:max-w-md">
            <DialogHeader>
              <DialogTitle>Clave creada: cópiala ahora</DialogTitle>
              <DialogDescription>
                Esta es la ÚNICA vez que se muestra. Se guarda solo su hash: si la
                pierdes, revoca y genera otra.
              </DialogDescription>
            </DialogHeader>
            <div className="flex items-center gap-2">
              <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 font-mono text-sm">
                {freshKey}
              </code>
              <Button variant="outline" size="sm" onClick={() => void copy()}>
                {copied ? (
                  <Copy className="size-4 text-emerald-600" aria-hidden />
                ) : (
                  <Copy className="size-4" aria-hidden />
                )}
                {copied ? 'Copiada' : 'Copiar'}
              </Button>
            </div>
            <DialogFooter>
              <Button onClick={() => setFreshKey(null)}>Ya la guardé</Button>
            </DialogFooter>
          </DialogContent>
        )}
      </Dialog>
    </section>
  );
}
