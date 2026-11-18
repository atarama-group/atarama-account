// Atarama Account — validación de entrada con zod (nada entra sin validar)
import { z } from 'zod';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  PASSWORD_RULES,
  passesRule,
} from './password-strength';
import { ROLES } from './roles';

// Usernames reservados: evitan suplantación de marca o de sistema
// (un atacante no podrá registrarse como "soporte", "admin", etc.).
// "owner" tampoco es registrable desde v6.8: el registro lo rechaza con 409
// (ver register/route.ts) salvo ALLOW_OWNER_CLAIM=1 — la ÚNICA puerta del
// dueño es scripts/seed-owner.mjs, que escribe directo a la BD.
export const RESERVED_USERNAMES = new Set([
  'admin', 'administrator', 'atarama', 'ataramagroup', 'atarama_group', 'group',
  'soporte', 'support', 'help', 'ayuda', 'root', 'system', 'sistema',
  'security', 'seguridad', 'staff', 'team', 'equipo', 'api', 'www',
  'info', 'contacto', 'contact', 'billing', 'abuse', 'official', 'oficial',
  'moderator', 'moderador', 'null', 'undefined', 'todos',
]);

// Username: 3-32 caracteres, letras/números/._- (empieza y termina alfanumérico).
// Se normaliza a minúsculas: "Ana" y "ana" no pueden ser cuentas distintas.
export const usernameSchema = z
  .string()
  .trim()
  .toLowerCase()
  .min(3, 'Mínimo 3 caracteres')
  .max(32, 'Máximo 32 caracteres')
  .regex(/^[a-z0-9._-]+$/, 'Solo letras, números, punto, guion y guion bajo');

// La contraseña puede escribirla el usuario o generarla el sistema: en ambos
// casos valen las reglas de password-strength.ts (fuente única cliente/servidor).
export const passwordSchema = PASSWORD_RULES.filter(
  (rule) => rule.id !== 'length' && rule.id !== 'username',
).reduce(
  (schema, rule) => schema.refine((value) => passesRule(rule.id, value), rule.label),
  z
    .string()
    .min(MIN_PASSWORD_LENGTH, `Mínimo ${MIN_PASSWORD_LENGTH} caracteres`)
    .max(MAX_PASSWORD_LENGTH, `Máximo ${MAX_PASSWORD_LENGTH} caracteres`),
);

export const registerSchema = z
  .object({
    username: usernameSchema,
    password: passwordSchema,
    // Consentimiento explícito: la casilla del modal de registro. Si falta o
    // es false, el refine de abajo rechaza el registro completo.
    acepta_terminos: z.boolean().optional(),
  })
  // La contraseña no puede contener el username (comparación en minúsculas).
  .refine((data) => passesRule('username', data.password, data.username), {
    message: 'La contraseña no puede contener tu username',
    path: ['password'],
  })
  .refine((data) => data.acepta_terminos === true, {
    message: 'Debes aceptar los Términos y la Política de Privacidad para crear la cuenta.',
    path: ['acepta_terminos'],
  });

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});

// ── Verificación en dos pasos (TOTP) ────────────────────────────────────────
export const totpCodeSchema = z
  .string()
  .trim()
  .regex(/^\d{6}$/, 'Escribe los 6 dígitos de tu app autenticadora');

// TOTP (6 dígitos) o un código de recuperación (XXXX-XXXX): el endpoint decide
// por la forma. Se aceptan espacios o guiones al escribirlo a mano.
export const codeOrRecoverySchema = z.string().trim().min(6).max(16);

export const twoFaEnableSchema = z.object({ code: totpCodeSchema });

export const twoFaDisableSchema = z.object({
  password: z.string().min(1, 'Escribe tu contraseña').max(128),
  code: codeOrRecoverySchema,
});

export const twoFaVerifySchema = z
  .object({
    challenge: z.string().min(20).max(1024),
    code: totpCodeSchema.optional(),
    recoveryCode: z.string().trim().min(6).max(16).optional(),
  })
  .refine((data) => Boolean(data.code ?? data.recoveryCode), {
    message: 'Falta el código de verificación',
    path: ['code'],
  });

// ── Step-up (confirmación sensible con el segundo factor) ───────────────────
// Campo OPCIONAL en las acciones que lo piden (ver docs/2fa-acciones-sensibles.md):
// los 6 dígitos TOTP o un código de recuperación. SOLO es obligatorio en la
// práctica si la cuenta del ACTOR tiene 2FA — eso lo decide verifyStepUp()
// en la ruta; si la cuenta no tiene 2FA, el campo se ignora.
// Techo 24 (= el del input de la UI): un código de recuperación escrito con
// espacios/guiones llega a 9-11; sobra margen sin abrir la puerta a basura.
export const stepUpCodeSchema = z.string().trim().min(6, 'Código demasiado corto').max(24).optional();

// Cambiar contraseña desde el panel (Seguridad): la nueva vale las mismas reglas
// que en el registro; la regla del username se comprueba en la ruta (necesita
// el username real de la BD, no el del formulario).
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Escribe tu contraseña actual').max(128),
  newPassword: passwordSchema,
  code: stepUpCodeSchema, // step-up si la cuenta tiene 2FA
});

// Correo de una cuenta: normalizado (trim + minúsculas). El índice único de la
// BD impide que dos cuentas lo compartan; el servidor comprueba también arriba
// para dar un error claro por campo.
export const emailSchema = z
  .string()
  .trim()
  .toLowerCase()
  .max(254, 'Máximo 254 caracteres')
  .email('Escribe un correo válido');

// Edición de una cuenta desde Admin · Usuarios (PATCH): todo opcional, se
// envía solo lo que cambia. El correo '' significa "quitar el correo". El rol
// es un string del escalafón (ROLES) y `suspended` un booleano (true =
// suspender, false = reactivar); QUIÉN puede asignar o suspender lo decide la
// ruta con roles.ts (un admin jamás asigna admin ni owner, y los admins no se
// suspenden entre ellos).
// La regla "no contener el username" se aplica en la ruta contra el username
// real de la cuenta objetivo.
export const adminEditSchema = z
  .object({
    username: usernameSchema.optional(),
    email: z.union([emailSchema, z.literal('')]).optional(),
    password: passwordSchema.optional(),
    role: z.enum(ROLES).optional(),
    suspended: z.boolean().optional(),
    // Saldo de créditos NUEVO en céntimos enteros (no delta): solo lo acepta
    // el owner — la puerta de rol vive en la ruta PATCH, no aquí. Límites:
    // ±S/ 10 000, saldo puede quedar negativo (deuda que bloquea el gasto).
    balanceCents: z.number().int().min(-1_000_000).max(1_000_000).optional(),
    // Step-up del ACTOR (owner/admin con 2FA): tocar credenciales, rol,
    // suspensión o saldo de OTRA cuenta exige su segundo factor.
    code: stepUpCodeSchema,
  })
  .refine(
    (v) =>
      v.username !== undefined ||
      v.email !== undefined ||
      v.password !== undefined ||
      v.role !== undefined ||
      v.suspended !== undefined ||
      v.balanceCents !== undefined,
    { message: 'Nada que cambiar.' },
  );

/** Revisión de un comprobante externo (Admin · Depósitos, owner/admin):
 *  aceptar EXIGE el monto a acreditar; rechazar NO lleva monto (cuerpo
 *  estricto: nada más entra). */
export const depositReviewSchema = z
  .strictObject({
    decision: z.enum(['accept', 'reject']),
    amountCents: z.number().int().min(1).max(500_000).optional(),
    // Step-up del ACTOR: acreditar o rechazar dinero con 2FA activa pide código.
    code: stepUpCodeSchema,
  })
  .refine((v) => v.decision === 'reject' || v.amountCents !== undefined, {
    message: 'Para aceptar, escribe el monto a acreditar en céntimos.',
  })
  .refine((v) => v.decision === 'accept' || v.amountCents === undefined, {
    message: 'Al rechazar no se acredita ningún monto.',
  });

// Edición de los datos visibles por su DUEÑO (PATCH /api/profile): solo el
// correo ('' = quitarlo). El rol y el resto de datos sensibles NO se tocan
// aquí: eso lo gestiona el staff desde Admin · Usuarios.
export const profileUpdateSchema = z
  .object({
    email: z.union([emailSchema, z.literal('')]).optional(),
    // Step-up: el correo ancla identidad y recuperación — con 2FA, código.
    code: stepUpCodeSchema,
  })
  .refine((v) => v.email !== undefined, {
    message: 'Nada que cambiar.',
  });

// Eliminar la PROPIA cuenta (Zona de peligro): contraseña actual + step-up.
export const accountDeleteSchema = z.object({
  password: z.string().min(1, 'Escribe tu contraseña').max(128),
  code: stepUpCodeSchema,
});

// ── Recuperación de cuenta («¿Olvidaste tu contraseña?» + verificación) ─────
// El identificador puede ser el username O el propio correo. La respuesta del
// endpoint es genérica SIEMPRE (no delata si la cuenta existe o tiene correo
// verificado): la validación de abajo es solo un tope de tamaño/sanidad.
export const forgotPasswordSchema = z.object({
  identifier: z.string().trim().min(1, 'Escribe tu usuario o correo').max(254),
});

// Canjear el token del enlace de recuperación por una contraseña nueva: la
// nueva vale las mismas reglas que en el registro (la del username la aplica
// la ruta contra la cuenta real).
export const resetPasswordSchema = z.object({
  token: z.string().trim().min(20, 'Enlace incompleto').max(120),
  newPassword: passwordSchema,
});

// Confirmar el código de verificación del correo (6 dígitos).
export const emailVerifySchema = z.object({
  code: z.string().trim().regex(/^\d{6}$/, 'El código son 6 dígitos'),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
