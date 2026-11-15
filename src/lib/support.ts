// Atarama Account — dominio de SOPORTE: la lista predeterminada de asuntos,
// los estados del ticket y la validación de adjuntos compartida por todas las
// rutas (usuario y staff). Una sola fuente de verdad para las dos UIs.
//
// AUTÓNOMA a propósito: la importan componentes de CLIENTE (la UI de soporte
// lee categorías y estados), así que aquí NO se importa nada que arrastre
// módulos de servidor (prisma/nodemailer) al bundle del navegador — el sniff
// de magic bytes vive replicado abajo, igual que en deposits.ts.

/** Asuntos predeterminados: el usuario NO escribe un asunto libre (así la
 *  cola llega clasificada), elige uno y describe su caso. `hint` es la ayuda
 *  que se ve bajo la etiqueta en el selector. */
export const TICKET_CATEGORIES = [
  {
    key: 'pago_recarga',
    label: 'Problema con un pago o recarga',
    hint: 'Yape, Plin o MercadoPago: enviaste el dinero y no pasó nada.',
  },
  {
    key: 'creditos',
    label: 'Créditos no acreditados o mal cobrados',
    hint: 'Tu saldo no cuadra: faltan abonos o hay un gasto que no hiciste.',
  },
  {
    key: 'acceso',
    label: 'No puedo entrar a mi cuenta',
    hint: 'Contraseña olvidada, 2FA que no acepta tu código o código de recuperación gastado.',
  },
  {
    key: 'app_grupo',
    label: 'Duda sobre una app del grupo',
    hint: 'Algo no funciona o no entiendes algo de otra app de Atarama Group.',
  },
  {
    key: 'error',
    label: 'Reportar un error (bug)',
    hint: 'Algo se rompió o se comporta raro: cuéntanos dónde y cómo.',
  },
  {
    key: 'otros',
    label: 'Otro asunto',
    hint: 'Cualquier cosa que no encaje en las anteriores.',
  },
] as const;

export type TicketCategory = (typeof TICKET_CATEGORIES)[number]['key'];

export function isTicketCategory(v: string): v is TicketCategory {
  return TICKET_CATEGORIES.some((c) => c.key === v);
}

export function categoryLabel(key: string): string {
  return TICKET_CATEGORIES.find((c) => c.key === key)?.label ?? 'Asunto';
}

/** Estados del ticket: open = espera respuesta del soporte; answered = el
 *  soporte ya contestó y espera al usuario; closed = finalizado (por cualquiera
 *  de las dos partes). El lado lo decide quién habló último. */
export const TICKET_STATUSES = ['open', 'answered', 'closed'] as const;
export type TicketStatus = (typeof TICKET_STATUSES)[number];

export const STATUS_LABELS: Record<TicketStatus, string> = {
  open: 'Pendiente de soporte',
  answered: 'Respondido por soporte',
  closed: 'Finalizado',
};

export function isTicketStatus(v: string): v is TicketStatus {
  return (TICKET_STATUSES as readonly string[]).includes(v);
}

/** límites duros (compartidos por rutas y UIs) */
export const TICKET_BODY_MAX = 2_000;
export const TICKET_FILE_MAX_BYTES = 5_000_000; // 5 MB por adjunto
export const TICKET_MAX_OPEN = 5; // por usuario: la cola del staff no se satura
export const TICKET_CREATE_LIMIT = 15; // por hora por IP (flood; el cap real de abiertos es TICKET_MAX_OPEN)
export const TICKET_REPLY_LIMIT = 20; // por 5 min por IP

export type Sniffed =
  | 'image/jpeg'
  | 'image/png'
  | 'image/webp'
  | 'application/pdf'
  | null;

/** MIME REAL del adjunto por magic bytes: fotos de comprobación (los mismos
 *  formatos que los comprobantes de depósito) más PDF para documentos. Nunca
 *  confiamos en el mime que declara el cliente. Lógica gemela de
 *  sniffImageMime (deposits.ts) + el check %PDF — sin imports de servidor. */
export function sniffSupportMime(buf: Buffer): Sniffed {
  if (buf.length >= 5 && buf.subarray(0, 5).toString('latin1') === '%PDF-') {
    return 'application/pdf';
  }
  if (buf.length < 12) return null;
  if (buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'image/jpeg';
  const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];
  if (png.every((b, i) => buf[i] === b)) return 'image/png';
  if (buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') {
    return 'image/webp';
  }
  return null;
}

/** Nombre original saneado para la descarga: sin rutas ni caracteres de
 *  control, con tope duro (la BD guarda VarChar(160)). */
export function safeFileName(name: unknown): string {
  return String(name ?? 'adjunto')
    .replace(/[\r\n\0]/g, '')
    .replace(/[/\\]/g, '-')
    .trim()
    .slice(0, 160) || 'adjunto';
}

/** Extensión razonable para un adjunto sin nombre o con nombre sin extensión. */
export function extForMime(mime: string): string {
  if (mime === 'image/jpeg') return 'jpg';
  if (mime === 'image/png') return 'png';
  if (mime === 'image/webp') return 'webp';
  if (mime === 'application/pdf') return 'pdf';
  return 'bin';
}
