// Atarama Account — metadatos compartidos de los eventos del historial:
// etiqueta en español, icono y si el evento marca alerta. Lo usan la tarjeta
// "Historial de actividad" (últimas 10) y la pestaña "Historial" (tabla
// completa) para no duplicar el mapa entre los dos componentes.
import {
  Coins,
  History,
  KeyRound,
  LogIn,
  LogOut,
  Mail,
  MonitorX,
  PlugZap,
  RefreshCw,
  Send,
  ShieldAlert,
  ShieldCheck,
  ShieldOff,
  ShoppingBag,
  Trash2,
  Unplug,
  UserRoundCog,
  UserRoundPlus,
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
  login: { label: 'Inicio de sesión', icon: LogIn },
  login_failed: { label: 'Inicio de sesión fallido', icon: ShieldAlert, danger: true },
  register: { label: 'Cuenta creada', icon: UserRoundPlus },
  logout: { label: 'Cierre de sesión', icon: LogOut },
  password_changed: { label: 'Contraseña cambiada', icon: KeyRound },
  session_revoked: { label: 'Sesión cerrada', icon: MonitorX },
  profile_updated: { label: 'Datos de la cuenta actualizados', icon: UserRoundCog },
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
  // Créditos (Mis créditos): recargas y gastos de las apps del grupo
  credit_recharge: { label: 'Créditos: recarga', icon: Coins },
  credit_spend: { label: 'Créditos: gasto en app', icon: ShoppingBag },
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
