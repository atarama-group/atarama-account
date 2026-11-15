// Atarama Account — tarjeta "Recarga externa — Yape / Plin" de Admin · Pagos:
// el número del grupo vive en BD (DepositConfig) y el owner lo cambia aquí sin
// tocar el .env. Vacío = la función se oculta para los usuarios. Con 2FA del
// owner, guardar pide el segundo factor (verifyStepUp) — es configuración de
// cobros, no un dato cosmético.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { Loader2, Save, Smartphone } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { StepUpField, useActorTwoFa } from '@/components/account/step-up-field';
import { useToast } from '@/hooks/use-toast';

interface YapeConfigCardProps {
  /** false = solo lectura (admins ven, el owner edita). */
  canEdit: boolean;
}

export function YapeConfigCard({ canEdit }: YapeConfigCardProps) {
  const [phone, setPhone] = useState('');
  const [saved, setSaved] = useState(''); // lo que hay en BD (para dirty)
  const [fromPanel, setFromPanel] = useState(false);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [code, setCode] = useState('');
  const [envPhone, setEnvPhone] = useState('');
  const twoFa = useActorTwoFa(true);
  const { toast } = useToast();

  const load = useCallback(async () => {
    try {
      const res = await fetch('/api/admin/payments/yape');
      if (!res.ok) throw new Error();
      const d = (await res.json()) as { yapePhone?: string; fromPanel?: boolean; envYapePhone?: string };
      setPhone(d.yapePhone ?? '');
      setSaved(d.yapePhone ?? '');
      setFromPanel(Boolean(d.fromPanel));
      setEnvPhone(d.envYapePhone ?? '');
    } catch {
      // sin configuración legible: la tarjeta queda vacía, no rompe la vista
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const dirty = phone.trim() !== saved;
  const phoneValid = phone.trim() === '' || /^[0-9 ]{6,24}$/.test(phone.trim());
  const codeOk = twoFa !== true || code.trim().length >= 6;
  const canSave = canEdit && dirty && phoneValid && codeOk && !saving;

  const save = async () => {
    setSaving(true);
    try {
      const res = await fetch('/api/admin/payments/yape', {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          yapePhone: phone.trim(),
          ...(twoFa === true && code.trim() ? { code: code.trim() } : {}),
        }),
      });
      const d = await res.json().catch(() => ({}));
      if (!res.ok) {
        toast({
          title: 'No se pudo guardar el número',
          description: d.error ?? 'Inténtalo de nuevo.',
          variant: 'destructive',
        });
        return;
      }
      setSaved(d.yapePhone ?? phone.trim());
      setFromPanel(true);
      setCode('');
      toast({
        title: (d.yapePhone ?? '') !== '' ? 'Recarga externa activada' : 'Recarga externa desactivada',
        description:
          (d.yapePhone ?? '') !== ''
            ? 'Los usuarios ya ven la tarjeta de Yape/Plin en Mis créditos.'
            : 'La tarjeta desapareció de Mis créditos; los envíos se rechazan.',
      });
    } catch {
      toast({
        title: 'Error de conexión',
        description: 'Inténtalo de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="rounded-xl border bg-card p-6 shadow-sm">
      <div className="flex items-center gap-2.5">
        <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-emerald-100">
          <Smartphone className="size-4.5 text-emerald-700" aria-hidden />
        </span>
        <div>
          <h2 className="text-lg font-bold">Recarga externa — Yape / Plin (Perú)</h2>
          <p className="text-xs text-muted-foreground">
            El número que ven los usuarios en Mis créditos para enviar soles y subir su
            comprobante.
          </p>
        </div>
      </div>

      {loading ? (
        <div className="mt-5">
          <Loader2 className="size-4 animate-spin text-muted-foreground" aria-hidden />
        </div>
      ) : (
        <div className="mt-5 grid gap-3">
          <div className="space-y-1.5">
            <Label htmlFor="yape-phone">Número Yape / Plin del grupo</Label>
            <Input
              id="yape-phone"
              value={phone}
              onChange={(e) => setPhone(e.target.value.replace(/[^0-9 ]/g, '').slice(0, 24))}
              inputMode="numeric"
              placeholder="951 213 845"
              disabled={!canEdit}
              className="font-mono"
              maxLength={24}
            />
            <p className="text-xs text-muted-foreground">
              {fromPanel
                ? 'Guardado desde el panel: manda sobre el respaldo del .env.'
                : 'Aún sin guardar aquí: mientras tanto vale el respaldo YAPE_PHONE del .env si existiera.'}{' '}
              Vacío = la función se oculta para los usuarios.
              {!fromPanel && envPhone !== '' && (
                <> El proceso tiene <span className="font-mono">YAPE_PHONE={envPhone}</span>: por eso
                la tarjeta está activa aunque no hayas guardado nada aquí.</>
              )}
              {!fromPanel && envPhone === '' && (
                <> El proceso <span className="font-mono">NO</span> cargó <span className="font-mono">YAPE_PHONE</span>:
                si ya lo pusiste en el .env, reinicia el servidor (las variables solo se leen al arrancar).</>
              )}
            </p>
          </div>

          {canEdit && twoFa === true && (
            <StepUpField
              id="stepup-yape"
              value={code}
              onChange={setCode}
              context="Para cambiar el número de cobro"
            />
          )}

          <Button onClick={() => void save()} disabled={!canSave}>
            {saving ? <Loader2 className="size-4 animate-spin" aria-hidden /> : <Save className="size-4" aria-hidden />}
            {saving ? 'Guardando…' : 'Guardar número'}
          </Button>
        </div>
      )}
    </div>
  );
}
