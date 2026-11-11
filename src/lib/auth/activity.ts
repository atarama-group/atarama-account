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
  | 'session_revoked'
  // Verificación en dos pasos (2FA)
  | '2fa_enabled'
  | '2fa_disabled'
  | '2fa_recovery_regenerated';

export interface ActivityInput {
  userId: string;
  type: ActivityType;
  /** Texto legible para el historial, p. ej. "Chrome en Windows · 1.2.3.4". */
  detail?: string;
  ip?: string;
  userAgent?: string;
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
      },
    });
  } catch (error) {
    console.error('[activity] no se pudo registrar el evento:', error);
  }
}

/** Compone el detalle estándar "Dispositivo · IP" para los eventos. */
export function activityDetail(device: string, ip: string): string {
  if (device && ip) return `${device} · ${ip}`;
  return device || ip || '';
}
