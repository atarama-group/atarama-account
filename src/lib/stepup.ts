// src/lib/stepup.ts — CONFIRMACIÓN SENSIBLE con el segundo factor (step-up).
//
// Patrón de Google/GitHub: una sesión viva basta para NAVEGAR, pero las
// acciones que cambian credenciales, identidad o dinero vuelven a pedir el
// segundo factor. Si la cuenta TIENE 2FA, la acción exige un código: los 6
// dígitos TOTP vigentes o un código de recuperación no gastado (para el que
// perdió la app). Si NO tiene 2FA, la acción pasa sin código: el alta es
// voluntaria — la política (docs/2fa-acciones-sensibles.md) recomienda
// activarlo, en particular a owner y admins.
//
// Anti-replay: el LOGIN consume el paso TOTP (twoFactorLastPeriod, estricto).
// El step-up NO consume el paso: puede convivir con el código que acaba de
// entrar al login dentro de su ventana de 30 s. El riesgo residual (reusar un
// código observado para OTRA acción en la misma media minuto) es aceptable
// frente al costo de bloquear al usuario legítimo; documentado en el informe.
import { db } from '@/lib/db';
import { openSecret } from '@/lib/auth/secret-box';
import { normalizeRecoveryCode, recoveryCodeHash, verifyTotp } from '@/lib/auth/totp';

export interface StepUpUser {
  id: string;
  twoFactorEnabled: boolean;
  twoFactorSecret: string | null;
}

export type StepUpResult =
  | { ok: true; method: 'none' | 'totp' | 'recovery' }
  | { ok: false; error: string };

/** ¿Esta cuenta exige código para las acciones sensibles? */
export function needsStepUp(user: StepUpUser): boolean {
  return user.twoFactorEnabled && !!user.twoFactorSecret;
}

/** Mensaje para el caso «tiene 2FA y no envió código»: la UI lo pinta tal
 *  cual — le dice EXACTAMENTE qué falta. */
export const STEP_UP_REQUIRED =
  'Tu cuenta tiene verificación en dos pasos: confirma la acción con un código de tu app autenticadora o un código de recuperación.';

/** Verifica el segundo factor para UNA acción sensible:
 *  - cuenta sin 2FA        → ok ('none'): sin código que pedir;
 *  - 6 dígitos             → TOTP vigente (ventana ±1 paso, igual que login);
 *  - otro formato          → código de recuperación de un solo uso (se GASTA);
 *  - cualquier otra cosa   → error con mensaje claro para la UI. */
export async function verifyStepUp(
  user: StepUpUser,
  code: string | undefined | null,
): Promise<StepUpResult> {
  if (!needsStepUp(user)) return { ok: true, method: 'none' };
  const raw = (code ?? '').trim();
  if (!raw) return { ok: false, error: STEP_UP_REQUIRED };

  if (/^\d{6}$/.test(normalizeRecoveryCode(raw))) {
    if (user.twoFactorSecret && verifyTotp(openSecret(user.twoFactorSecret), raw)) {
      return { ok: true, method: 'totp' };
    }
  } else {
    const spent = await db.recoveryCode.updateMany({
      where: {
        codeHash: recoveryCodeHash(raw),
        userId: user.id,
        usedAt: null,
      },
      data: { usedAt: new Date() },
    });
    if (spent.count === 1) return { ok: true, method: 'recovery' };
  }
  return { ok: false, error: 'Código incorrecto.' };
}
