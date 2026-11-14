// Atarama Account — creación REAL de enlaces de pago: el ÚNICO punto que habla
// con MercadoPago. Espejo de lib/email/send.ts.
//
// Lo usan DOS entradas: POST /api/payments (las apps hermanas, con su clave
// atpa_…) y la creación manual de prueba en Admin · Pagos. Quien llama ya
// habrá autenticado, limitado y validado; aquí solo queda hablar con el
// proveedor y devolver el enlace.
//
//   · Nunca lanza: devuelve ok/false con un error TRUNCADO y sin secretos (el
//     cuerpo de error de MercadoPago no repite el access token, y por si acaso
//     jamás interpolamos las variables de configuración en los mensajes).
//   · Timeout de 15 s: una app hermana nunca se queda colgada esperando.
//   · La divisa SIEMPRE es USD (los cobros del grupo son en dólares) y el
//     `external_reference` SIEMPRE lleva la app que cobró: la conciliación
//     con MercadoPago se puede hacer sin tocar las apps.
//   · Proveedor activo: primero la BD (Admin · Pagos), luego el ENTORNO
//     (MERCADOPAGO_ACCESS_TOKEN). Con ninguno: NO_PROVIDER_ERROR.
import { db } from '@/lib/db';
import { openSecret } from '@/lib/auth/secret-box';
import { envPaymentProvider } from './config';
import type { PaymentValues } from './config';
import type { PaymentProviderId } from './providers';

export interface CreatePaymentInput {
  amount: number;
  description: string;
  externalReference: string;
  /** Divisa ISO-4217 de la preferencia. Por defecto USD (los cobros de las
   *  apps); las RECARGAS de créditos pasan 'PEN' (la moneda del grupo). */
  currency?: string;
  payerEmail?: string;
  backUrls?: { success?: string; failure?: string; pending?: string };
  /** Nombre de la app que cobra (para el external_reference y el historial). */
  sourceApp: string;
}

export type CreatePaymentResult =
  | { ok: true; provider: PaymentProviderId; id: string; url: string }
  | { ok: false; provider: PaymentProviderId | ''; error: string };

const TIMEOUT_MS = 15_000;

export const NO_PROVIDER_ERROR = 'El servicio de pagos no está configurado todavía.';

/** Proveedor ACTIVO con sus variables descifradas. Primero la BD (Admin ·
 *  Pagos); si no hay — o el blob es ilegible por una rotación de AUTH_SECRET
 *  — se cae al ENTORNO (.env). Exportado también para los créditos: el webhook
 *  y la verificación de recargas hablan DIRECTO con la API de MercadoPago. */
export async function activeProvider(): Promise<{
  id: PaymentProviderId;
  values: PaymentValues;
} | null> {
  const row = await db.mercadoPagoConfig.findFirst({ where: { active: true } });
  if (row) {
    try {
      const parsed: unknown = JSON.parse(openSecret(row.dataEnc));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        return { id: row.provider as PaymentProviderId, values: parsed as PaymentValues };
      }
    } catch {
      // blob corrupto o AUTH_SECRET rotado: cae al entorno si existe
    }
  }
  return envPaymentProvider();
}

/** Título sin saltos (un item de preferencia de MP) y con tope duro. */
function cleanDescription(s: string): string {
  return s.replace(/[\r\n]+/g, ' ').trim().slice(0, 180);
}

/** Referencia externa: app + lo que la app mande. MercadoPago la devuelve en
 *  cada notificación: así cada app encuentra SUS cobros sin buscar más. */
function buildExternalReference(sourceApp: string, fromApp: string): string {
  const app = sourceApp.replace(/[\r\n]+/g, ' ').trim().slice(0, 40);
  const own = fromApp.replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
  return own ? `${app}:${own}` : app;
}

type WireResult = { id: string; url: string } | { error: string };

async function createMercadoPagoPreference(
  v: PaymentValues,
  input: CreatePaymentInput,
): Promise<WireResult> {
  const urls = input.backUrls ?? {};
  const httpsUrls = Object.fromEntries(
    Object.entries(urls)
      .filter(([, u]) => typeof u === 'string' && u.startsWith('https://') && u.length <= 300)
      .map(([k, u]) => [k, u]),
  );
  const body = {
    items: [
      {
        title: cleanDescription(input.description),
        quantity: 1,
        unit_price: input.amount,
        currency_id: /^[A-Z]{3}$/.test(input.currency ?? '') ? input.currency : 'USD',
      },
    ],
    external_reference: buildExternalReference(input.sourceApp, input.externalReference),
    statement_descriptor: 'ATARAMA',
    ...(Object.keys(httpsUrls).length > 0 ? { back_urls: httpsUrls } : {}),
    ...(input.payerEmail ? { payer: { email: input.payerEmail } } : {}),
    metadata: { source_app: input.sourceApp.slice(0, 64), origin: 'atarama-account' },
  };

  const res = await fetch('https://api.mercadopago.com/checkout/preferences', {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${String(v.accessToken)}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(body),
    signal: AbortSignal.timeout(TIMEOUT_MS),
  });
  if (!res.ok) {
    const txt = await res.text().catch(() => '');
    return { error: `MercadoPago respondió ${res.status}${txt ? `: ${txt.slice(0, 200)}` : ''}` };
  }
  const data = (await res.json().catch(() => ({}))) as {
    id?: string;
    init_point?: string;
    sandbox_init_point?: string;
  };
  const url = data.init_point || data.sandbox_init_point || '';
  if (!data.id || !url) return { error: 'MercadoPago no devolvió el enlace de pago.' };
  return { id: String(data.id), url };
}

/** Crea el enlace de pago. Jamás lanza; el error ya viene truncado y sin
 *  secretos para poder devolverse tal cual a la app que pidió el cobro. */
export async function createPaymentLink(input: CreatePaymentInput): Promise<CreatePaymentResult> {
  const active = await activeProvider();
  if (!active) return { ok: false, provider: '', error: NO_PROVIDER_ERROR };

  const description = cleanDescription(input.description);
  if (!description) {
    return { ok: false, provider: active.id, error: 'La descripción quedó vacía.' };
  }

  try {
    const wire = await createMercadoPagoPreference(active.values, input);
    if ('error' in wire) return { ok: false, provider: active.id, error: wire.error };
    return { ok: true, provider: active.id, id: wire.id, url: wire.url };
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return {
      ok: false,
      provider: active.id,
      error: `Fallo de red o del proveedor: ${msg.slice(0, 200)}`,
    };
  }
}
