// Atarama Account — configuración del servicio de pagos (lado servidor).
//
// Espejo de lib/email/config.ts, simplificado a UN proveedor (mercadopago):
//   · Las variables viajan en UN JSON cifrado con secret-box (AES-256-GCM,
//     clave derivada de AUTH_SECRET): un dump de la BD no entrega el token.
//   · El token JAMÁS vuelve al cliente: el GET lo muestra enmascarado y el PUT
//     acepta el campo vacío como "conservar el guardado".
//   · FALLBACK AL ENTORNO: si no hay nada guardado/activo (o el blob quedó
//     ilegible tras rotar AUTH_SECRET), el cobro usa MERCADOPAGO_ACCESS_TOKEN
//     (o alias MP_ACCESS_TOKEN / MERCADO_PAGO_ACCESS_TOKEN) del .env o de las
//     variables del sistema. Lo de la BD SIEMPRE gana sobre el entorno.
import { db } from '@/lib/db';
import { sealSecret, openSecret } from '@/lib/auth/secret-box';
import { loadEnv } from '@/lib/env';
import { PAYMENT_PROVIDERS, paymentProviderSpec, type PaymentProviderId } from './providers';

export type PaymentValues = Record<string, string>;

const MAX_TEXT = 500;

/** Enmascara el token para mostrarlo: APP_U••••x7Kf. */
export function maskPaymentSecret(v: string): string {
  if (v.length < 12) return '••••';
  return `${v.slice(0, 5)}••••${v.slice(-4)}`;
}

/** Token de MercadoPago del ENTORNO (fallback de Admin · Pagos). */
export function envPaymentProvider(): { id: PaymentProviderId; values: PaymentValues } | null {
  loadEnv();
  const token =
    process.env.MERCADOPAGO_ACCESS_TOKEN?.trim() ||
    process.env.MP_ACCESS_TOKEN?.trim() ||
    process.env.MERCADO_PAGO_ACCESS_TOKEN?.trim() ||
    '';
  if (!token) return null;
  return { id: 'mercadopago', values: { accessToken: token } };
}

type MergeResult =
  | { ok: true; values: PaymentValues }
  | { ok: false; error: string };

/** Valida los valores entrantes contra la especificación y los fusiona con lo
 *  guardado. El token vacío o ausente significa "sin cambios" (solo posible
 *  si ya hay algo guardado). */
export function mergePaymentValues(
  provider: PaymentProviderId,
  incoming: unknown,
  existing: PaymentValues | null,
): MergeResult {
  const spec = paymentProviderSpec(provider);
  if (!spec) return { ok: false, error: 'Proveedor desconocido.' };
  if (typeof incoming !== 'object' || incoming === null) {
    return { ok: false, error: 'Faltan las variables de configuración.' };
  }
  const raw = incoming as Record<string, unknown>;
  const out: PaymentValues = {};

  for (const f of spec.fields) {
    const s = typeof raw[f.key] === 'string' ? (raw[f.key] as string).trim() : '';

    if (f.secret) {
      // Vacío = conservar el token guardado (si lo hay).
      if (s === '') {
        const cur = existing?.[f.key];
        if (typeof cur === 'string' && cur !== '') {
          out[f.key] = cur;
          continue;
        }
        if (f.required) return { ok: false, error: `${f.label}: es obligatorio la primera vez.` };
        out[f.key] = '';
        continue;
      }
      if (f.pattern && !f.pattern.test(s)) {
        return { ok: false, error: `${f.label} ${f.patternHint ?? 'no tiene el formato esperado.'}` };
      }
      if (s.length > MAX_TEXT) return { ok: false, error: `${f.label}: demasiado largo.` };
      out[f.key] = s;
      continue;
    }

    if (s === '' && f.required) return { ok: false, error: `${f.label}: es obligatorio.` };
    if (s !== '') {
      if (f.pattern && !f.pattern.test(s)) {
        return { ok: false, error: `${f.label} ${f.patternHint ?? 'no tiene el formato esperado.'}` };
      }
      if (s.length > MAX_TEXT) return { ok: false, error: `${f.label}: máximo ${MAX_TEXT} caracteres.` };
    }
    out[f.key] = s;
  }

  return { ok: true, values: out };
}

export interface PaymentProviderStatus {
  id: string;
  configured: boolean;
  active: boolean;
  summary: string;
  /** SOLO los campos no secretos (para precargar el modal). */
  values: PaymentValues;
  updatedAt: string | null;
  updatedBy: string;
  /** true = hay token de ESTE proveedor en el entorno (.env/variables). */
  envConfigured: boolean;
  /** Token del entorno enmascarado ("APP_U••••x7Kf"). */
  envSummary: string;
}

/** Estado del proveedor de pagos, para el tile de Admin · Pagos. */
export async function getPaymentStatus(): Promise<PaymentProviderStatus[]> {
  const rows = await db.mercadoPagoConfig.findMany();
  const env = envPaymentProvider();
  const envValues = env?.values ?? null;

  return PAYMENT_PROVIDERS.map((spec) => {
    const row = rows.find((r) => r.provider === spec.id);
    let values: PaymentValues | null = null;
    if (row) {
      try {
        const parsed: unknown = JSON.parse(openSecret(row.dataEnc));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          values = parsed as PaymentValues;
        }
      } catch {
        values = null; // blob corrupto o AUTH_SECRET rotado: se ve como sin configurar
      }
    }

    const publicValues: PaymentValues = {};
    if (values) {
      for (const f of spec.fields) {
        if (!f.secret && values[f.key] !== undefined) publicValues[f.key] = values[f.key];
      }
    }

    const envForProvider = env && env.id === spec.id ? envValues : null;
    const envSummary = envForProvider
      ? `${maskPaymentSecret(String(envForProvider.accessToken ?? ''))}`
      : '';

    return {
      id: spec.id,
      configured: values !== null,
      active: row?.active ?? false,
      summary: values ? `${maskPaymentSecret(String(values.accessToken ?? ''))}` : '',
      values: publicValues,
      updatedAt: row?.updatedAt?.toISOString() ?? null,
      updatedBy: row?.updatedBy ?? '',
      envConfigured: envForProvider !== null,
      envSummary,
    };
  });
}

/** Guarda (o fusiona) la configuración del proveedor de pagos. */
export async function savePaymentConfig(
  provider: PaymentProviderId,
  incoming: unknown,
  updatedBy: string,
): Promise<MergeResult> {
  const row = await db.mercadoPagoConfig.findUnique({ where: { provider } });
  let existing: PaymentValues | null = null;
  if (row) {
    try {
      const parsed: unknown = JSON.parse(openSecret(row.dataEnc));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed as PaymentValues;
      }
    } catch {
      existing = null;
    }
  }

  const merged = mergePaymentValues(provider, incoming, existing);
  if (!merged.ok) return merged;

  const dataEnc = sealSecret(JSON.stringify(merged.values));
  await db.mercadoPagoConfig.upsert({
    where: { provider },
    create: { provider, dataEnc, updatedBy, active: true },
    update: { dataEnc, updatedBy },
  });
  return { ok: true, values: merged.values };
}

/** Activa el proveedor (exclusivo; útil si más adelante hay varios). */
export async function activatePaymentProvider(provider: PaymentProviderId): Promise<boolean> {
  const row = await db.mercadoPagoConfig.findUnique({ where: { provider } });
  if (!row) return false;
  await db.mercadoPagoConfig.update({ where: { provider }, data: { active: true } });
  return true;
}

/** Borra la configuración guardada. false = no había nada. */
export async function deletePaymentConfig(provider: PaymentProviderId): Promise<boolean> {
  const gone = await db.mercadoPagoConfig.deleteMany({ where: { provider } });
  return gone.count > 0;
}
