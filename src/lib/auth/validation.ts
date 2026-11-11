// Atarama Account — validación de entrada con zod (nada entra sin validar)
import { z } from 'zod';
import {
  MAX_PASSWORD_LENGTH,
  MIN_PASSWORD_LENGTH,
  PASSWORD_RULES,
  passesRule,
} from './password-strength';

// Usernames reservados: evitan suplantación de marca o de sistema
// (un atacante no podrá registrarse como "soporte", "admin", etc.).
// OJO: "owner" NO está reservado — es la cuenta que nace owner (roles.ts).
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
  })
  // La contraseña no puede contener el username (comparación en minúsculas).
  .refine((data) => passesRule('username', data.password, data.username), {
    message: 'La contraseña no puede contener tu username',
    path: ['password'],
  });

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});

// Cambiar contraseña desde el panel (Seguridad): la nueva vale las mismas reglas
// que en el registro; la regla del username se comprueba en la ruta (necesita
// el username real de la BD, no el del formulario).
export const changePasswordSchema = z.object({
  currentPassword: z.string().min(1, 'Escribe tu contraseña actual').max(128),
  newPassword: passwordSchema,
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
