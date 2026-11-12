// Atarama Account — especificación de los proveedores de email (Admin · Email).
//
// La usan DOS lados: el modal (renderiza el formulario de variables por
// proveedor) y la API (valida y fusiona los valores). Vive en lib sin imports
// de servidor para que cliente y servidor compartan UNA sola fuente de verdad:
// qué campos tiene cada proveedor, cuáles son secretos y cómo se validan.
//
// Orden = orden de las tarjetas: Resend primera, Brevo segunda, SMTP genérico
// de tercero (cubre cualquier servidor: el propio de Brevo, Gmail con app
// password, un VPS con Postfix...).
export type EmailProviderId = 'resend' | 'brevo' | 'smtp';

export interface EmailFieldSpec {
  key: string;
  label: string;
  /** password = input oculto; number = puerto; checkbox = TLS directo. */
  type: 'text' | 'password' | 'number' | 'checkbox';
  required: boolean;
  /** Secreto: se cifra al guardar y JAMÁS vuelve al cliente (ni enmascarado en
   *  los valores del GET; el resumen del tile sí lo muestra tapado). Vacío en
   *  el PUT significa "conservar el que ya está guardado". */
  secret?: boolean;
  placeholder?: string;
  /** Formato exigido (solo se comprueba si viene con contenido). */
  pattern?: RegExp;
  patternHint?: string;
  hint?: string;
}

export interface EmailProviderSpec {
  id: EmailProviderId;
  name: string;
  tagline: string; // descripción del tile
  fields: EmailFieldSpec[];
}

export const EMAIL_PROVIDERS: EmailProviderSpec[] = [
  {
    id: 'resend',
    name: 'Resend',
    tagline: 'API moderna para correo transaccional. La primera opción.',
    fields: [
      {
        key: 'apiKey',
        label: 'API key',
        type: 'password',
        required: true,
        secret: true,
        placeholder: 're_…',
        pattern: /^re_[A-Za-z0-9._-]{10,}$/,
        patternHint: 'debe empezar por "re_" (dashboard de Resend → API Keys).',
        hint: 'Se guarda cifrada en la base de datos; nunca se vuelve a mostrar.',
      },
      {
        key: 'fromEmail',
        label: 'Correo del remitente',
        type: 'text',
        required: true,
        placeholder: 'hola@atarama.com',
        hint: 'Un dominio verificado en Resend.',
      },
      {
        key: 'fromName',
        label: 'Nombre del remitente',
        type: 'text',
        required: false,
        placeholder: 'Atarama',
      },
    ],
  },
  {
    id: 'brevo',
    name: 'Brevo',
    tagline: 'La alternativa con 300 correos/día gratis. Segunda opción.',
    fields: [
      {
        key: 'apiKey',
        label: 'API key (v3)',
        type: 'password',
        required: true,
        secret: true,
        placeholder: 'xkeysib-…',
        pattern: /^xkeysib-[A-Za-z0-9._-]{10,}$/,
        patternHint: 'debe empezar por "xkeysib-" (Brevo → SMTP & API → API Keys).',
        hint: 'Se guarda cifrada en la base de datos; nunca se vuelve a mostrar.',
      },
      {
        key: 'fromEmail',
        label: 'Correo del remitente',
        type: 'text',
        required: true,
        placeholder: 'hola@atarama.com',
        hint: 'Un remitente validado en Brevo.',
      },
      {
        key: 'fromName',
        label: 'Nombre del remitente',
        type: 'text',
        required: false,
        placeholder: 'Atarama',
      },
    ],
  },
  {
    id: 'smtp',
    name: 'SMTP genérico',
    tagline: 'Cualquier servidor SMTP por host, puerto y credenciales.',
    fields: [
      {
        key: 'host',
        label: 'Servidor (host)',
        type: 'text',
        required: true,
        placeholder: 'smtp-relay.brevo.com',
      },
      {
        key: 'port',
        label: 'Puerto',
        type: 'number',
        required: true,
        placeholder: '587',
      },
      {
        key: 'secure',
        label: 'TLS directo',
        type: 'checkbox',
        required: false,
        hint: 'Marca solo si usas el puerto 465 (TLS desde el primer byte); 587 arranca en claro y luego sube a TLS con STARTTLS.',
      },
      {
        key: 'username',
        label: 'Usuario SMTP',
        type: 'text',
        required: true,
        placeholder: 'usuario@atarama.com',
      },
      {
        key: 'password',
        label: 'Contraseña SMTP',
        type: 'password',
        required: true,
        secret: true,
        hint: 'Se guarda cifrada en la base de datos; nunca se vuelve a mostrar.',
      },
      {
        key: 'fromEmail',
        label: 'Correo del remitente',
        type: 'text',
        required: true,
        placeholder: 'hola@atarama.com',
      },
      {
        key: 'fromName',
        label: 'Nombre del remitente',
        type: 'text',
        required: false,
        placeholder: 'Atarama',
      },
    ],
  },
];

export const isEmailProviderId = (v: string): v is EmailProviderId =>
  EMAIL_PROVIDERS.some((p) => p.id === v);

export const providerSpec = (id: string): EmailProviderSpec | null =>
  EMAIL_PROVIDERS.find((p) => p.id === id) ?? null;
