// Atarama Account — metadatos compartidos de los eventos del historial:
// etiqueta en español, icono y si el evento marca alerta. Lo usan la tarjeta
// "Historial de actividad" (últimas 10) y la pestaña "Historial" (tabla
// completa) para no duplicar el mapa entre los dos componentes.
// v6.6 — cobertura COMPLETA: TODO tipo de ACTIVITY_TYPES tiene etiqueta aquí,
// para que ningún evento del historial se muestre crudo (el fallback queda
// como red de seguridad para tipos futuros aún sin entrada).
import {
  BadgeCheck,
  Ban,
  Coins,
  Download,
  FileText,
  History,
  KeyRound,
  Landmark,
  LifeBuoy,
  Link2,
  LogIn,
  LogOut,
  Mail,
  MailX,
  MonitorX,
  PlugZap,
  ReceiptText,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  ShoppingBag,
  Trash2,
  Undo2,
  Unplug,
  UserRoundCheck,
  UserRoundCog,
  UserRoundPlus,
  UserRoundX,
  BellRing,
  BellOff,
  type LucideIcon,
} from 'lucide-react';

export interface ActivityEvent {
  id: string;
  type: string;
  detail: string;
  ip: string;
  createdAt: string;
  /** true = evento de AUDITORÍA (el staff actuó sobre esta cuenta): se muestra
   *  en el historial pero no lleva papelera (no lo borra el usuario). */
  admin?: boolean;
}

export const EVENT_META: Record<string, { label: string; icon: LucideIcon; danger?: boolean }> = {
  // Notificaciones (v6.9): aviso dejado por una app hermana (ingesta) y
  // cambio de preferencias de notificación (Seguridad)
  app_notification: { label: 'Notificación de una app', icon: BellRing },
  notify_prefs: { label: 'Preferencias de notificación cambiadas', icon: BellOff },
  login: { label: 'Inicio de sesión', icon: LogIn },
  login_failed: { label: 'Inicio de sesión fallido', icon: ShieldAlert, danger: true },
  register: { label: 'Cuenta creada', icon: UserRoundPlus },
  logout: { label: 'Cierre de sesión', icon: LogOut },
  password_changed: { label: 'Contraseña cambiada', icon: KeyRound },
  // Recuperación de cuenta: canje del enlace y confirmación del correo
  password_reset: { label: 'Contraseña restablecida', icon: KeyRound },
  email_verified: { label: 'Correo confirmado', icon: BadgeCheck },
  // Staff sobre esta cuenta (auditoría): se muestran SIN papelera
  role_changed: { label: 'Rol de la cuenta cambiado', icon: UserRoundCog },
  account_suspended: { label: 'Cuenta suspendida', icon: UserRoundX, danger: true },
  account_unsuspended: { label: 'Cuenta reactivada', icon: UserRoundCheck },
  session_revoked: { label: 'Sesión cerrada', icon: MonitorX },
  profile_updated: { label: 'Datos de la cuenta actualizados', icon: UserRoundCog },
  // Verificación en dos pasos (2FA)
  '2fa_enabled': { label: 'Verificación en dos pasos activada', icon: ShieldCheck },
  '2fa_disabled': { label: 'Verificación en dos pasos desactivada', icon: ShieldOff, danger: true },
  '2fa_recovery_regenerated': { label: 'Códigos de recuperación regenerados', icon: RefreshCw },
  // Borrar historia nunca es invisible: la limpieza se registra a sí misma.
  activity_deleted: { label: 'Evento del historial eliminado', icon: Trash2 },
  activity_purged: { label: 'Historial de actividad borrado', icon: Trash2, danger: true },
  // Staff: configuración del envío de email (Admin · Email)
  email_config: { label: 'Configuración de email', icon: Mail },
  // Staff: claves de envío para las apps hermanas (Admin · Email)
  email_key: { label: 'Clave de envío (apps)', icon: KeyRound },
  // Envío de correo: manual del staff o petición de otra app del grupo
  email_send: { label: 'Envío de email', icon: Send },
  // Aplicaciones conectadas (OIDC): entradas federadas y desconectado
  oidc_login: { label: 'Entrada federada (app del grupo)', icon: PlugZap },
  oidc_disconnect: { label: 'Aplicación desconectada', icon: Unplug, danger: true },
  // Owner: registro/modificación/revocación de apps hermanas
  oidc_app: { label: 'Aplicación hermana actualizada', icon: PlugZap },
  // Staff: servicio de cobros y enlaces de pago
  payment_config: { label: 'Configuración de pagos', icon: Landmark },
  payment_create: { label: 'Enlace de pago creado', icon: Link2 },
  // Créditos (Mis créditos): recargas, gastos y revisiones del comprobante
  credit_recharge: { label: 'Créditos: recarga', icon: Coins },
  credit_spend: { label: 'Créditos: gasto en app', icon: ShoppingBag },
  credit_deposit: { label: 'Comprobante de recarga externa', icon: ReceiptText },
  // v6.6: reversión automática por reembolso/contracargo en MercadoPago
  credit_refund: { label: 'Créditos revertidos (reembolso)', icon: Undo2, danger: true },
  // Privacidad: descarga de datos y bloqueo de correos
  data_export: { label: 'Descarga de tus datos', icon: Download },
  email_optout: { label: 'Bloqueo de correos actualizado', icon: Ban },
  // Soporte: tickets como conversación
  ticket_created: { label: 'Ticket de soporte creado', icon: LifeBuoy },
  ticket_reply: { label: 'Respuesta de soporte', icon: LifeBuoy },
  ticket_closed: { label: 'Ticket finalizado', icon: LifeBuoy },
  // Libro de Reclamaciones: hoja presentada (v6.6) y respuesta formal del staff
  reclamacion_created: { label: 'Reclamación presentada', icon: FileText },
  reclamacion_respondida: { label: 'Reclamación respondida', icon: FileText },
  // v6.5: el receptor canceló la verificación de su correo desde el enlace
  email_verify_cancelled: { label: 'Verificación de correo cancelada', icon: MailX, danger: true },
};

/** Evento desconocido (futuro): se muestra tal cual, sin romper la tabla. */
export const fallbackMeta = (type: string) => ({ label: type, icon: History });

export const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });
