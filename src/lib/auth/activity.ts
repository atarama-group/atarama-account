// Atarama Account — helper ÚNICO de registro de actividad.
//
// Todo evento relevante de la cuenta (login, logout, cambio de contraseña,
// sesión revocada...) pasa por logActivity(): una sola función, un solo
// formato, una sola tabla (ActivityLog). Nunca lanza: la actividad es un
// testigo, no una parte crítica — si fallara el INSERT, el flujo de auth
// sigue adelante y el fallo queda en el log del servidor.
import { db } from '@/lib/db';

export type ActivityType =
  | 'login'
  | 'login_failed'
  | 'register'
  | 'logout'
  | 'password_changed'
  // Recuperación de cuenta: canje del enlace «¿Olvidaste tu contraseña?»
  // (password_reset) y confirmación del correo que la habilita
  // (email_verified). El pedido del enlace NO se registra: la respuesta es
  // genérica y no delata cuentas con correo (un evento delataría).
  | 'password_reset'
  | 'email_verified'
  // Cambio de rol desde Admin · Usuarios (owner asigna cualquiera;
  // admin solo soporte y usuario)
  | 'role_changed'
  // Suspensión/reactivación de cuentas desde Admin · Usuarios
  | 'account_suspended'
  | 'account_unsuspended'
  | 'session_revoked'
  | 'profile_updated'
  // Verificación en dos pasos (2FA)
  | '2fa_enabled'
  | '2fa_disabled'
  | '2fa_recovery_regenerated'
  // El usuario limpia su propio historial (la limpieza se registra a sí misma)
  | 'activity_deleted'
  | 'activity_purged'
  // Staff configura el envío de email (Admin · Email)
  | 'email_config'
  // Claves de envío para las apps hermanas (crear / revocar, Admin · Email)
  | 'email_key'
  // Envío de correo: botón manual del staff o petición de otra app del grupo
  // (en ese caso userId es null: evento de sistema sin cuenta detrás)
  | 'email_send'
  // Inicio de sesión FEDERADO: el usuario autorizó a una app hermana a usar
  // su identidad (OIDC, Admin · Aplicaciones registra esas apps)
  | 'oidc_login'
  // El usuario desconecta una app en «Aplicaciones conectadas» (panel)
  | 'oidc_disconnect'
  // Registro/modificación/revocación de apps hermanas (solo owner)
  | 'oidc_app'
  // Staff configura el servicio de cobros (Admin · Pagos, solo owner)
  | 'payment_config'
  // Enlace de pago: botón manual del owner o petición de otra app del grupo
  // (en ese caso userId es null: evento de sistema sin cuenta detrás)
  | 'payment_create'
  // Créditos (Mis créditos): recargas del usuario y gastos que hacen las apps
  // con su clave de cobro (el gasto se registra en la cuenta que lo sufre)
  | 'credit_recharge'
  | 'credit_spend'
  // Recarga EXTERNA por Yape/Plin: el staff revisa el comprobante que el
  // usuario subió y la aprueba (abona) o la rechaza
  | 'credit_deposit'
  // Privacidad v5.6: el usuario descarga TODOS sus datos (ZIP) y activa o
  // desactiva el bloqueo de correos (opt-out, filtro central en send.ts)
  | 'data_export'
  | 'email_optout'
  // Soporte: tickets como conversación — el usuario abre, ambos lados
  // responden y cualquiera lo da por finalizado
  | 'ticket_created'
  | 'ticket_reply'
  // Libro de Reclamaciones (D.S. 011-2011-PCM): el staff registra la
  // respuesta formal a una hoja del libro virtual
  | 'reclamacion_respondida'
  // v6.5: el receptor del correo de verificación NO reconoce la dirección y la
  // cancela con el enlace del propio correo (no hace falta cuenta ni sesión)
  | 'email_verify_cancelled'
  | 'ticket_closed';

export interface ActivityInput {
  /** Cuenta del actor. undefined = evento de SISTEMA (p. ej. un envío pedido
   *  por otra app con su clave de API): no aparece en el historial de ninguna
   *  cuenta (las consultas filtran por userId) y la retención lo purga igual. */
  userId?: string;
  type: ActivityType;
  /** Texto legible para el historial, p. ej. "Chrome en Windows · 1.2.3.4". */
  detail?: string;
  ip?: string;
  userAgent?: string;
  /** v6.5 — Auditoría de acciones de admin: true SOLO cuando el evento nace de
   *  una mutación hecha por el staff desde Admin (cambiar un rol, suspender,
   *  aprobar un depósito, configurar el email…). La sección Admin · Auditoría
   *  lista exactamente estos; las acciones del usuario sobre su propia cuenta
   *  quedan en false aunque las ejecute alguien con rol de staff. */
  admin?: boolean;
  /** v6.5 — El staff que EJECUTÓ la acción, cuando difiere de userId: los
   *  eventos sobre otra cuenta (suspender, cambiar rol) llevan userId = cuenta
   *  afectada (su historial) y actorId = staff (la auditoría). Si actorId no
   *  viene y admin es true, el actor es el propio userId (configuraciones del
   *  staff: email, pagos, apps). */
  actorId?: string;
}

/** Registra un evento de la cuenta. Best-effort: jamás lanza. */
export async function logActivity(input: ActivityInput): Promise<void> {
  try {
    await db.activityLog.create({
      data: {
        userId: input.userId,
        type: input.type,
        detail: input.detail ?? '',
        ip: input.ip ?? '',
        userAgent: input.userAgent ?? '',
        admin: input.admin ?? false,
        // Sin actorId explícito, la acción admin la hizo el propio userId
        // (configuraciones del staff); en eventos sobre OTRO cuenta el caller
        // pasa actorId aparte.
        actorId: input.actorId ?? (input.admin ? (input.userId ?? null) : null),
      },
    });
  } catch (error) {
    console.error('[activity] no se pudo registrar el evento:', error);
  }
  maybePrune();
}

// ── Retención (privacidad: IP y user-agent son datos personales) ────────────
// Política del Historial: SOLO se conservan los eventos de los últimos 7
// días; todo lo anterior se elimina de la base de datos. Cada entrada (login,
// segundo paso de la 2FA, registro) ejecuta purgeOldActivity() — que limpia
// TODA la BD, no solo la cuenta que entra — y maybePrune() queda como red de
// seguridad oportunista.
export const RETAIN_ACTIVITY_DAYS = 7; // historial: los últimos 7 días
const RETAIN_SESSION_DAYS = 30; // sesiones: los JWT viven 7 días; 30 sobra

/** Purga GLOBAL (toda la BD) de eventos y sesiones por encima de la
 *  retención. La llama cada entrada a la app (login/2FA/registro) y
 *  maybePrune() como red de seguridad. Puede lanzar si la BD falla: los
 *  llamadores la tratan como best-effort (jamás bloquean el flujo de auth). */
export async function purgeOldActivity(): Promise<{ logs: number; sessions: number }> {
  const now = Date.now();
  const cutoffActivity = new Date(now - RETAIN_ACTIVITY_DAYS * 24 * 60 * 60 * 1000);
  const cutoffSessions = new Date(now - RETAIN_SESSION_DAYS * 24 * 60 * 60 * 1000);
  const [logs, sessions] = await Promise.all([
    db.activityLog.deleteMany({ where: { createdAt: { lt: cutoffActivity } } }),
    db.session.deleteMany({ where: { createdAt: { lt: cutoffSessions } } }),
  ]);
  if (logs.count || sessions.count) {
    console.log(
      `[activity] retención: ${logs.count} eventos y ${sessions.count} sesiones viejas eliminadas`,
    );
  }
  return { logs: logs.count, sessions: sessions.count };
}

const PRUNE_CHANCE = 0.02; // ~1 de cada 50 eventos dispara la limpieza
const PRUNE_EVERY_MS = 60 * 60 * 1000; // y como mucho 1 vez por hora/proceso

let lastPrune = 0;

/** Limpieza oportunista (red de seguridad de purgeOldActivity): sin cron ni
 *  servicios externos. Se dispara tras algunos eventos y como mucho una vez
 *  por hora por proceso. Best-effort: si falla, no afecta al flujo de auth. */
function maybePrune(): void {
  const now = Date.now();
  if (Math.random() > PRUNE_CHANCE || now - lastPrune < PRUNE_EVERY_MS) return;
  lastPrune = now;
  void purgeOldActivity().catch((error) =>
    console.error('[activity] retención: no se pudo limpiar:', error),
  );
}

/** Compone el detalle estándar "Dispositivo · IP" para los eventos. */
export function activityDetail(device: string, ip: string): string {
  if (device && ip) return `${device} · ${ip}`;
  return device || ip || '';
}
