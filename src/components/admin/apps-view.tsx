// Atarama Account — Admin · Aplicaciones: las apps hermanas que inician
// sesión con Atarama Account (OIDC) y envían su correo por aquí. SOLO EL
// OWNER llega a esta sección: registrar una app entrega client_secret y
// clave de email (mostrados UNA vez) y revocarla los mata a los dos.
// Todo el trabajo real está en /api/admin/aplicaciones y lib/oidc/clients.ts:
// aquí solo hay UI.
'use client';

import { useCallback, useEffect, useState } from 'react';
import {
  AppWindow, Ban, Copy, Globe, KeyRound, Loader2, Plus, RefreshCw, Shuffle,
} from 'lucide-react';
import {
  Dialog, DialogContent, DialogDescription, DialogFooter, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Skeleton } from '@/components/ui/skeleton';
import { useToast } from '@/hooks/use-toast';

interface AppRow {
  id: string;
  name: string;
  clientId: string;
  redirectUris: string[];
  createdBy: string;
  lastAuthAt: string | null;
  revokedAt: string | null;
  createdAt: string;
  emailKey: {
    id: string;
    keyPrefix: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
  } | null;
  paymentKey: {
    id: string;
    keyPrefix: string;
    lastUsedAt: string | null;
    revokedAt: string | null;
  } | null;
}

interface Secrets {
  clientId?: string;
  clientSecret?: string;
  emailKey?: string;
  paymentKey?: string;
}

const fecha = (iso: string | null) =>
  iso
    ? new Date(iso).toLocaleString('es-ES', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })
    : '—';

/** Caja monoespaciada con botón de copiar para los secretos de un solo vistazo. */
function SecretField({ label, value }: { label: string; value: string }) {
  const [copied, setCopied] = useState(false);
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(value);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // portapapeles bloqueado: sigue visible para copiar a mano
    }
  };
  return (
    <div className="space-y-1.5">
      <Label>{label}</Label>
      <div className="flex items-center gap-2">
        <code className="min-w-0 flex-1 truncate rounded-md bg-muted px-3 py-2 font-mono text-sm">
          {value}
        </code>
        <Button variant="outline" size="sm" onClick={() => void copy()}>
          <Copy className={copied ? 'size-4 text-emerald-600' : 'size-4'} aria-hidden />
          {copied ? 'Copiado' : 'Copiar'}
        </Button>
      </div>
    </div>
  );
}

export function AdminAppsView() {
  const [apps, setApps] = useState<AppRow[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState('');
  const [uris, setUris] = useState('');
  const [busy, setBusy] = useState<'create' | 'edit' | 'rotate' | 'revoke' | null>(null);
  const [fieldError, setFieldError] = useState<string | null>(null);
  const [fresh, setFresh] = useState<Secrets | null>(null); // secretos UNA vez
  const [editRow, setEditRow] = useState<AppRow | null>(null);
  const [editUris, setEditUris] = useState('');
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/aplicaciones');
      if (!res.ok) throw new Error();
      const data = await res.json();
      setApps(data.apps);
    } catch {
      setApps([]);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const register = async () => {
    setBusy('create');
    setFieldError(null);
    try {
      const redirectUris = uris.split('\n').map((l) => l.trim()).filter(Boolean);
      const res = await fetch('/api/admin/aplicaciones', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ name: name.trim(), redirectUris }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.app) {
        setFieldError(data.error ?? 'No se pudo registrar la app.');
        return;
      }
      setApps(data.apps);
      setFresh({
        clientId: data.app.clientId,
        clientSecret: data.clientSecret,
        emailKey: data.emailKey,
        paymentKey: data.paymentKey,
      });
      setCreating(false);
      setName('');
      setUris('');
    } catch {
      // Fallo de red: el formulario sigue abierto con el error a la vista.
      setFieldError('Error de conexión. Inténtalo de nuevo.');
    } finally {
      setBusy(null);
    }
  };

  const rotate = async (row: AppRow) => {
    setBusy('rotate');
    try {
      const res = await fetch('/api/admin/aplicaciones', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id, action: 'rotate-secret' }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.clientSecret) {
        toast({ title: 'No se pudo rotar', description: data.error ?? 'Inténtalo de nuevo.' });
        return;
      }
      setApps(data.apps);
      setFresh({ clientId: row.clientId, clientSecret: data.clientSecret });
      toast({ title: 'Secreto rotado', description: 'El anterior dejó de valer en este instante.' });
    } catch {
      // Rotar mata el secreto viejo: un fallo silencioso aquí duele doble.
      toast({ title: 'No se pudo rotar', description: 'Error de conexión. El secreto anterior sigue activo.', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const saveUris = async () => {
    if (!editRow) return;
    setBusy('edit');
    try {
      const redirectUris = editUris.split('\n').map((l) => l.trim()).filter(Boolean);
      const res = await fetch('/api/admin/aplicaciones', {
        method: 'PUT',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: editRow.id, redirectUris }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.app) {
        toast({ title: 'No se pudo guardar', description: data.error ?? 'Inténtalo de nuevo.' });
        return;
      }
      setApps(data.apps);
      setEditRow(null);
    } catch {
      toast({ title: 'No se pudo guardar', description: 'Error de conexión. Inténtalo de nuevo.', variant: 'destructive' });
    } finally {
      setBusy(null);
    }
  };

  const revoke = async (row: AppRow) => {
    setBusy('revoke');
    try {
      const res = await fetch('/api/admin/aplicaciones', {
        method: 'DELETE',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ id: row.id }),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({ title: 'No se pudo revocar', description: data.error ?? 'Inténtalo de nuevo.' });
        return;
      }
      setApps(data.apps);
      toast({
        title: 'App revocada',
        description: `"${row.name}" ya no puede iniciar sesión ni enviar correo.`,
      });
    } catch {
      toast({ title: 'No se pudo revocar', description: 'Error de conexión. La app sigue activa.', variant: 'destructive' });
    } finally {
      setBusy(null);
      setConfirmId(null);
    }
  };

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold tracking-tight">Aplicaciones</h1>
          <p className="text-sm text-muted-foreground">
            Las apps del grupo que inician sesión con Atarama Account (OIDC) y envían su
            correo por aquí. Solo el owner registra y revoca.
          </p>
        </div>
        <div className="flex gap-2">
          <Button size="sm" onClick={() => { setName(''); setUris(''); setFieldError(null); setCreating(true); }}>
            <Plus className="size-4" aria-hidden />
            Registrar app
          </Button>
          <Button variant="ghost" size="sm" onClick={() => void load()}>
            <RefreshCw className="size-4" aria-hidden />
            Actualizar
          </Button>
        </div>
      </div>

      {apps === null && (
        <div className="space-y-2">
          <Skeleton className="h-16 rounded-lg" />
          <Skeleton className="h-16 rounded-lg" />
        </div>
      )}

      {apps !== null && apps.length === 0 && (
        <p className="rounded-lg border border-dashed p-4 text-sm text-muted-foreground">
          Todavía no hay apps: registra la primera y recibirás su client_id, su secreto y su
          clave de email y su clave de cobro (pagos en USD) en el mismo paso.
        </p>
      )}

      {apps !== null && apps.length > 0 && (
        <ul className="space-y-3">
          {apps.map((a) => (
            <li key={a.id} className="rounded-xl border bg-card p-4 sm:p-5">
              <div className="flex flex-wrap items-start justify-between gap-x-4 gap-y-2">
                <div className="flex items-start gap-3">
                  <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100">
                    <AppWindow className="size-5 text-indigo-700" aria-hidden />
                  </span>
                  <div className="min-w-0">
                    <p className="flex flex-wrap items-center gap-2 font-semibold">
                      {a.name}
                      {a.revokedAt ? (
                        <Badge variant="secondary">Revocada</Badge>
                      ) : (
                        <Badge className="bg-emerald-600 text-white hover:bg-emerald-600">Activa</Badge>
                      )}
                    </p>
                    <p className="font-mono text-xs text-muted-foreground">
                      client_id {a.clientId} · creada {fecha(a.createdAt)}
                      {!a.revokedAt && ` · último login ${fecha(a.lastAuthAt)}`}
                    </p>
                  </div>
                </div>
                {!a.revokedAt && (
                  <div className="flex flex-wrap gap-2">
                    <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => { setEditRow(a); setEditUris(a.redirectUris.join('\n')); }}>
                      <Globe className="size-4" aria-hidden />
                      URIs
                    </Button>
                    <Button variant="outline" size="sm" disabled={busy !== null} onClick={() => void rotate(a)}>
                      {busy === 'rotate' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Shuffle className="size-4" aria-hidden />}
                      Rotar secreto
                    </Button>
                    <Button
                      variant="ghost"
                      size="sm"
                      className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                      disabled={busy !== null}
                      onClick={() => {
                        if (confirmId === a.id) {
                          void revoke(a);
                          return;
                        }
                        setConfirmId(a.id);
                        setTimeout(() => setConfirmId(null), 3000);
                      }}
                    >
                      {busy === 'revoke' && confirmId === a.id ? (
                        <Loader2 className="size-4 animate-spin" aria-hidden />
                      ) : (
                        <Ban className="size-4" aria-hidden />
                      )}
                      {confirmId === a.id ? '¿Confirmar?' : 'Revocar'}
                    </Button>
                  </div>
                )}
              </div>
              <div className="mt-3 grid gap-2 text-xs text-muted-foreground sm:grid-cols-2">
                <p className="truncate">
                  <span className="font-medium text-foreground">URLs de retorno:</span>{' '}
                  {a.redirectUris[0] ?? '—'}
                  {a.redirectUris.length > 1 && ` (+${a.redirectUris.length - 1} más)`}
                </p>
                <p>
                  <span className="font-medium text-foreground">Clave email:</span>{' '}
                  <code className="font-mono">{a.emailKey?.keyPrefix ?? '—'}••••••••</code>
                  {a.emailKey?.revokedAt ? ' (revocada)' : ` · último uso ${fecha(a.emailKey?.lastUsedAt ?? null)}`}
                </p>
                <p>
                  <span className="font-medium text-foreground">Clave cobro (USD):</span>{' '}
                  <code className="font-mono">{a.paymentKey?.keyPrefix ?? '—'}••••••••</code>
                  {a.paymentKey?.revokedAt ? ' (revocada)' : ` · último uso ${fecha(a.paymentKey?.lastUsedAt ?? null)}`}
                </p>
              </div>
            </li>
          ))}
        </ul>
      )}

      {/* Registro: nombre + URIs → secretos UNA sola vez. */}
      <Dialog open={creating} onOpenChange={(o) => { if (!o) { setCreating(false); setFieldError(null); } }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Registrar aplicación</DialogTitle>
            <DialogDescription>
              La app podrá iniciar sesión con Atarama Account (OIDC) y enviar correo con su
              propia clave. Al guardar recibirás client_id, secreto y clave email: se muestran
              UNA sola vez.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            <div className="space-y-1.5">
              <Label htmlFor="app-name">
                Nombre de la app<span className="text-destructive"> *</span>
              </Label>
              <Input
                id="app-name"
                value={name}
                placeholder="Tienda Web"
                maxLength={64}
                autoComplete="off"
                disabled={busy !== null}
                onChange={(e) => setName(e.target.value)}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="app-uris">
                URLs de retorno (una por línea)<span className="text-destructive"> *</span>
              </Label>
              <textarea
                id="app-uris"
                value={uris}
                placeholder={'https://tienda.atarama.com/auth/callback\nhttp://localhost:3000/callback'}
                rows={3}
                className="w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm placeholder:text-muted-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                disabled={busy !== null}
                onChange={(e) => setUris(e.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                El login SOLO redirige a estas URLs exactas (https; http solo en localhost).
              </p>
            </div>
            {fieldError && (
              <p className="rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2 text-sm text-destructive">
                {fieldError}
              </p>
            )}
          </div>
          <DialogFooter>
            <Button onClick={() => void register()} disabled={busy !== null || name.trim().length < 2 || uris.trim().length < 8}>
              {busy === 'create' ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <KeyRound className="size-4" aria-hidden />}
              Registrar y generar claves
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Editar URLs de retorno. */}
      <Dialog open={editRow !== null} onOpenChange={(o) => { if (!o) setEditRow(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>URLs de retorno de «{editRow?.name}»</DialogTitle>
            <DialogDescription>Una por línea. El login solo redirige a estas URLs exactas.</DialogDescription>
          </DialogHeader>
          <textarea
            value={editUris}
            rows={4}
            className="w-full rounded-md border border-input bg-transparent px-3 py-2 font-mono text-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
            disabled={busy !== null}
            onChange={(e) => setEditUris(e.target.value)}
          />
          <DialogFooter>
            <Button onClick={() => void saveUris()} disabled={busy !== null || editUris.trim().length < 8}>
              {busy === 'edit' && <Loader2 className="size-4 animate-spin" aria-hidden />}
              Guardar
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* Secretos de un solo vistazo. */}
      <Dialog open={fresh !== null} onOpenChange={(o) => { if (!o) setFresh(null); }}>
        <DialogContent className="sm:max-w-lg">
          <DialogHeader>
            <DialogTitle>Copia ahora: se muestran UNA sola vez</DialogTitle>
            <DialogDescription>
              En la base de datos solo viven sus hashes. Si pierdes alguno, rota el secreto o
              revoca la app y registra otra.
            </DialogDescription>
          </DialogHeader>
          <div className="space-y-3">
            {fresh?.clientId && <SecretField label="client_id (público)" value={fresh.clientId} />}
            {fresh?.clientSecret && <SecretField label="client_secret (del backend de la app)" value={fresh.clientSecret} />}
            {fresh?.emailKey && <SecretField label="Clave de email (Authorization: Bearer)" value={fresh.emailKey} />}
            {fresh?.paymentKey && <SecretField label="Clave de cobro · pagos en USD (Authorization: Bearer)" value={fresh.paymentKey} />}
          </div>
          <DialogFooter>
            <Button onClick={() => setFresh(null)}>Ya los guardé</Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
