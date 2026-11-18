// Atarama Account — notificaciones por correo (v6.9): un solo módulo decide
// QUÉ llega al buzón del usuario y bajo qué condiciones.
//
//   notify({ userId, kind })  →  correo si procede; NUNCA lanza.
//
// Reglas del sistema:
//  · SEGURIDAD siempre sale (transaccional: ni el opt-out la apaga — avisos
//    de sesión nueva, contraseña, 2FA, suspensión… son la alarma de la casa).
//  · DINERO / SOPORTE / APPS respetan las preferencias del usuario
//    (User.notifyMoney / notifySupport / notifyApps; switches en Seguridad).
//  · Solo correos VERIFICADOS reciben nada: un correo asignado por el staff
//    y nunca confirmado no es una dirección de la que sepamos que es suya.
//  · El filtro central de opt-out (send.ts) sigue siendo el ÚNICO punto de
//    paso: aquí no se duplica ninguna comprobación de opt-out, solo se
//    decide si esta categoría merece el envío.
//  · Dedup en memoria: el mismo (userId, kind) dentro de 10 minutos no
//    reenvía (un flujo que dispara dos veces no bombardea el buzón).
//  · Best-effort total: sin proveedor configurado o con el envío fallido,
//    notify() calla — el historial de actividad ya quedó escrito por la
//    ruta que disparó el aviso.
import { db } from '@/lib/db';
import { corporateEmail } from '@/lib/email/templates';
import { sendEmail } from '@/lib/email/send';

// ── Categorías ──────────────────────────────────────────────────────────────
type Category = 'security' | 'money' | 'support' | 'apps';

// ── Tipos de notificación: la lista ES el catálogo (añadir un aviso = una
//    entrada aquí + la llamada notify() en la ruta que ya escribe logActivity) ──
export const NOTIFY_KINDS = [
  // Seguridad: SIEMPRE sale por correo (transaccional)
  'new_device',
  'password_reset_used',
  'password_changed',
  'password_changed_by_staff',
  '2fa_enabled',
  '2fa_disabled',
  '2fa_recovery_regenerated',
  'account_suspended',
  'account_unsuspended',
  'session_revoked_remote',
  'data_exported',
  // Dinero (apagable: notifyMoney)
  'recharge_confirmed',
  'recharge_rejected',
  'deposit_accepted',
  'deposit_rejected',
  'credit_refund',
  // Soporte (apagable: notifySupport)
  'staff_replied',
  'ticket_closed_by_staff',
  // Apps hermanas (apagable: notifyApps)
  'app_first_auth',
  'app_notification',
] as const;

export type NotifyKind = (typeof NOTIFY_KINDS)[number];

const CATEGORY_OF: Record<NotifyKind, Category> = {
  new_device: 'security',
  password_reset_used: 'security',
  password_changed: 'security',
  password_changed_by_staff: 'security',
  '2fa_enabled': 'security',
  '2fa_disabled': 'security',
  '2fa_recovery_regenerated': 'security',
  account_suspended: 'security',
  account_unsuspended: 'security',
  session_revoked_remote: 'security',
  data_exported: 'security',
  recharge_confirmed: 'money',
  recharge_rejected: 'money',
  deposit_accepted: 'money',
  deposit_rejected: 'money',
  credit_refund: 'money',
  staff_replied: 'support',
  ticket_closed_by_staff: 'support',
  app_first_auth: 'apps',
  app_notification: 'apps',
};

// ── Contenido de cada aviso ─────────────────────────────────────────────────
export interface NotifyInput {
  userId: string;
  kind: NotifyKind;
  /** Contexto corto para el cuerpo (importe, dispositivo, nombre de la app). */
  detail?: string;
  /** Para app_notification: el aviso que dejó la app hermana. */
  appBody?: string;
  /** Enlace opcional del aviso (solo apps: URL https que registró la app). */
  url?: string;
}

interface KindSpec {
  subject: (n: NotifyInput) => string;
  title: string;
  intro: (n: NotifyInput) => string;
  /** true cuando el CTA es el enlace de la app (app_notification). */
  ctaFromUrl?: boolean;
  footer: string;
}

const FOOTER_SEC =
  'Si no fuiste tú, entra en tu cuenta desde un dispositivo de confianza, cambia la contraseña de inmediato y avísanos por Soporte.';
const FOOTER_STD =
  'Este aviso sale porque tu cuenta de Atarama Account tiene la notificación activada — puedes gestionarla en Panel → Seguridad.';

const SPECS: Record<NotifyKind, KindSpec> = {
  new_device: {
    subject: () => 'Nueva sesión en tu cuenta de Atarama Account',
    title: 'Entraste desde un dispositivo nuevo',
    intro: (n) =>
      `Detectamos una sesión iniciada desde un dispositivo o dirección que no habíamos visto en esta cuenta: ${n.detail ?? '—'}.`,
    footer: FOOTER_SEC,
  },
  password_reset_used: {
    subject: () => 'Tu contraseña de Atarama Account fue restablecida',
    title: 'Contraseña restablecida',
    intro: () =>
      'Se canjeó un enlace de «¿Olvidaste tu contraseña?» y la contraseña de tu cuenta cambió. Todas las sesiones abiertas fueron cerradas.',
    footer: FOOTER_SEC,
  },
  password_changed: {
    subject: () => 'Cambió la contraseña de tu cuenta Atarama Account',
    title: 'Contraseña cambiada',
    intro: () => 'La contraseña de tu cuenta acaba de cambiar desde la sección Seguridad.',
    footer: FOOTER_SEC,
  },
  password_changed_by_staff: {
    subject: () => 'Nueva contraseña en tu cuenta Atarama Account',
    title: 'Te asignaron una contraseña nueva',
    intro: (n) =>
      `El equipo de Atarama estableció una contraseña nueva para tu cuenta${n.detail ? ` (${n.detail})` : ''}. Cámbiala por una tuya cuanto antes desde Seguridad.`,
    footer: FOOTER_SEC,
  },
  '2fa_enabled': {
    subject: () => 'Verificación en dos pasos activada',
    title: '2FA activada',
    intro: () =>
      'La verificación en dos pasos (TOTP) quedó activada en tu cuenta: cada inicio de sesión pedirá un código de tu aplicación autenticadora.',
    footer: FOOTER_SEC,
  },
  '2fa_disabled': {
    subject: () => 'Verificación en dos pasos desactivada',
    title: '2FA desactivada',
    intro: () =>
      'La verificación en dos pasos de tu cuenta fue desactivada. Tu cuenta ahora se protege solo con la contraseña.',
    footer: FOOTER_SEC,
  },
  '2fa_recovery_regenerated': {
    subject: () => 'Códigos de recuperación de 2FA regenerados',
    title: 'Códigos de recuperación nuevos',
    intro: () =>
      'Se generaron nuevos códigos de recuperación para tu cuenta; los anteriores dejaron de valer. Guárdalos en un lugar seguro.',
    footer: FOOTER_SEC,
  },
  account_suspended: {
    subject: () => 'Tu cuenta de Atarama Account fue suspendida',
    title: 'Cuenta suspendida',
    intro: (n) => `Tu cuenta fue suspendida por el equipo de Atarama${n.detail ? `: ${n.detail}` : ''}. Todas tus sesiones fueron cerradas.`,
    footer: 'Si crees que fue un error, escríbenos por el formulario de Soporte del panel.',
  },
  account_unsuspended: {
    subject: () => 'Tu cuenta de Atarama Account fue reactivada',
    title: 'Cuenta reactivada',
    intro: () => 'Tu cuenta vuelve a estar activa: ya puedes iniciar sesión normalmente.',
    footer: FOOTER_STD,
  },
  session_revoked_remote: {
    subject: () => 'Sesión cerrada en tu cuenta de Atarama Account',
    title: 'Sesión cerrada',
    intro: (n) => `Una de tus sesiones fue cerrada desde el panel de Atarama: ${n.detail ?? '—'}.`,
    footer: FOOTER_SEC,
  },
  data_exported: {
    subject: () => 'Exportaste los datos de tu cuenta',
    title: 'Exportación de datos',
    intro: () =>
      'Se descargó un ZIP con todos los datos que Atarama Account guarda sobre tu cuenta (Ley N.º 29733: derecho de acceso y portabilidad).',
    footer: FOOTER_STD,
  },
  recharge_confirmed: {
    subject: () => 'Recarga de créditos confirmada',
    title: 'Recarga confirmada',
    intro: (n) =>
      `Tu recarga de créditos se verificó contra MercadoPago y se acreditó: ${n.detail ?? '—'}. El detalle está en Panel → Mis créditos.`,
    footer: FOOTER_STD,
  },
  recharge_rejected: {
    subject: () => 'Tu recarga de créditos no se pudo confirmar',
    title: 'Recarga rechazada',
    intro: (n) => `MercadoPago rechazó el pago de tu recarga (${n.detail ?? 'sin detalle'}). No se acreditó nada a tu saldo.`,
    footer: FOOTER_STD,
  },
  deposit_accepted: {
    subject: () => 'Comprobante de recarga aprobado',
    title: 'Comprobante aprobado',
    intro: (n) =>
      `El equipo de Atarama revisó tu comprobante de Yape/Plin y lo aprobó: se acreditó ${n.detail ?? '—'} a tu saldo.`,
    footer: FOOTER_STD,
  },
  deposit_rejected: {
    subject: () => 'Comprobante de recarga rechazado',
    title: 'Comprobante rechazado',
    intro: () =>
      'El equipo de Atarama no pudo validar tu comprobante de Yape/Plin y no se acreditó nada. Puedes subir uno nuevo desde Panel → Mis créditos.',
    footer: FOOTER_STD,
  },
  credit_refund: {
    subject: () => 'Reversión de créditos por reembolso en MercadoPago',
    title: 'Reversión de créditos',
    intro: (n) =>
      `El pago de tu recarga fue reembolsado o contracargado en MercadoPago: se revirtió ${n.detail ?? '—'} de tu saldo (política de no reembolso de créditos).`,
    footer: 'Con el saldo negativo, los gastos quedan bloqueados hasta la próxima recarga.',
  },
  staff_replied: {
    subject: () => 'El soporte respondió tu ticket',
    title: 'Respuesta del soporte',
    intro: (n) => `El soporte respondió tu ticket «${n.detail ?? '—'}». Lee la respuesta completa en Panel → Soporte.`,
    footer: FOOTER_STD,
  },
  ticket_closed_by_staff: {
    subject: () => 'Tu ticket de soporte fue finalizado',
    title: 'Ticket finalizado',
    intro: (n) => `El soporte dio por finalizado tu ticket «${n.detail ?? '—'}». Si el problema vuelve, puedes abrir uno nuevo.`,
    footer: FOOTER_STD,
  },
  app_first_auth: {
    subject: () => 'Autorizaste una aplicación nueva',
    title: 'App autorizada',
    intro: (n) =>
      `Autorizaste a la aplicación «${n.detail ?? '—'}» a usar tu cuenta de Atarama Account para iniciar sesión (login federado).`,
    footer: 'Puedes desconectarla cuando quieras en Panel → Conectadas.',
  },
  app_notification: {
    subject: () => 'Nueva notificación de una aplicación',
    title: 'Notificación de una app',
    intro: (n) => `«${n.detail ?? '—'}» te dejó un aviso: ${n.appBody ?? ''}`,
    ctaFromUrl: true,
    footer: 'Las notificaciones de las apps del grupo se guardan y consultan en Panel → Conectadas.',
  },
};

// ── Dedup en memoria (proceso local; no es persistente a propósito) ─────────
const DEDUP_MS = 10 * 60 * 1000;
const recent = new Map<string, number>();
let lastSweep = 0;

function seenRecently(key: string): boolean {
  const now = Date.now();
  if (now - lastSweep > DEDUP_MS) {
    // barrido oportunista: el Map no crece sin control
    lastSweep = now;
    for (const [k, ts] of recent) if (now - ts > DEDUP_MS) recent.delete(k);
  }
  const ts = recent.get(key);
  if (ts !== undefined && now - ts < DEDUP_MS) return true;
  recent.set(key, now);
  return false;
}

/** Panel como destino del botón: APP_URL si está fijada; sin ella no hay
 *  enlace absoluto fiable y el correo sale sin botón (solo texto). */
function panelUrl(): string | null {
  const base = process.env.APP_URL;
  return base ? `${base.replace(/\/+$/, '')}/panel` : null;
}

/** Envía (si procede) el aviso por correo. Jamás lanza: los errores del
 *  proveedor se tragan igual que en logActivity — el aviso es un extra, no
 *  una parte del flujo de la ruta que lo dispara. */
export async function notify(input: NotifyInput): Promise<void> {
  try {
    const spec = SPECS[input.kind];
    if (!spec) return;

    // Dedup: el mismo aviso para la misma cuenta dentro de 10 min no reenvía.
    // Para app_notification el detalle entra en la clave: DOS avisos distintos
    // de la misma app son DOS correos (el dedup solo corta el reenvío del
    // MISMO texto, y la fila de la ingesta se guarda siempre).
    const dedupKey =
      input.kind === 'app_notification'
        ? `${input.userId}:${input.kind}:${input.detail ?? ''}:${input.appBody ?? ''}`
        : `${input.userId}:${input.kind}`;
    if (seenRecently(dedupKey)) return;

    // ¿La categoría del aviso está activada? (seguridad: siempre)
    const user = await db.user.findUnique({
      where: { id: input.userId },
      select: {
        email: true,
        emailVerifiedAt: true,
        notifyMoney: true,
        notifySupport: true,
        notifyApps: true,
      },
    });
    if (!user?.email || !user.emailVerifiedAt) return;
    const category = CATEGORY_OF[input.kind];
    if (category === 'money' && !user.notifyMoney) return;
    if (category === 'support' && !user.notifySupport) return;
    if (category === 'apps' && !user.notifyApps) return;

    // Botón: para app_notification manda la URL de la app (validada https por
    // la ingesta); para el resto, el panel si hay APP_URL.
    const cta = spec.ctaFromUrl
      ? input.url
        ? { label: 'Abrir la aplicación', href: input.url }
        : undefined
      : (() => {
          const base = panelUrl();
          return base ? { label: 'Abrir mi panel', href: base } : undefined;
        })();

    const mail = corporateEmail({
      title: spec.title,
      intro: spec.intro(input),
      cta,
      footer: spec.footer,
    });

    await sendEmail({
      to: [user.email],
      subject: spec.subject(input),
      ...mail,
      // Seguridad sale SIEMPRE (transaccional); el resto respeta el opt-out
      // en el filtro central de send.ts.
      transactional: category === 'security',
    });
  } catch {
    // silencio total: una notificación jamás rompe el flujo de la ruta
  }
}
