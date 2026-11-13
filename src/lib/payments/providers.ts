// Atarama Account — especificación del proveedor de pagos (Admin · Pagos).
//
// La usan DOS lados, igual que lib/email/providers: el modal del panel
// (renderiza el formulario) y la API (valida y fusiona los valores).
//
// MercadoPago es el único proveedor por ahora, como "una tarjeta": si mañana
// entra Stripe u otro, se añade aquí y la arquitectura (config cifrada en BD
// + fallback al entorno + claves por app) no cambia.
export type PaymentProviderId = 'mercadopago';

export interface PaymentFieldSpec {
  key: string;
  label: string;
  type: 'text' | 'password';
  required: boolean;
  /** Secreto: se cifra al guardar y JAMÁS vuelve al cliente. */
  secret?: boolean;
  placeholder?: string;
  pattern?: RegExp;
  patternHint?: string;
  hint?: string;
}

export interface PaymentProviderSpec {
  id: PaymentProviderId;
  name: string;
  tagline: string;
  fields: PaymentFieldSpec[];
}

export const PAYMENT_PROVIDERS: PaymentProviderSpec[] = [
  {
    id: 'mercadopago',
    name: 'MercadoPago',
    tagline:
      'Enlaces de pago en dólares (USD) para las apps del grupo: cobros de servicios, suscripciones y productos.',
    fields: [
      {
        key: 'accessToken',
        label: 'Access token de producción',
        type: 'password',
        required: true,
        secret: true,
        placeholder: 'APP_USR-…',
        // Formato real de MP: APP_USR-<n>-<n>-<hex> (o TEST_/APP_KEY-). Se
        // exige el guion de prefijo para no aceptar pegotes de otro servicio.
        pattern: /^(APP|TEST)_USR-[A-Za-z0-9_-]{20,}$/,
        patternHint:
          'debe empezar por "APP_USR-" (MercadoPago → Tus integraciones → Credenciales de producción).',
        hint: 'Se guarda cifrado en la base de datos; nunca se vuelve a mostrar. También puedes dejarlo en el .env como MERCADOPAGO_ACCESS_TOKEN y se detecta solo.',
      },
    ],
  },
];

export const isPaymentProviderId = (v: string): v is PaymentProviderId =>
  PAYMENT_PROVIDERS.some((p) => p.id === v);

export const paymentProviderSpec = (id: string): PaymentProviderSpec | null =>
  PAYMENT_PROVIDERS.find((p) => p.id === id) ?? null;
