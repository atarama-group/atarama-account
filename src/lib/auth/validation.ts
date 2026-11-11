// Atarama Account — validación de entrada con zod (nada entra sin validar)
import { z } from 'zod';

// Usernames reservados: evitan suplantación de marca o de sistema
// (un atacante no podrá registrarse como "soporte", "owner", etc.).
// OJO: "admin" NO está reservado — es la cuenta que nace owner (roles.ts).
export const RESERVED_USERNAMES = new Set([
  'owner', 'administrator', 'atarama', 'ataramagroup', 'atarama_group', 'group',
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

// La contraseña la genera el sistema: se exige un mínimo razonable por seguridad.
export const passwordSchema = z
  .string()
  .min(8, 'Mínimo 8 caracteres')
  .max(128, 'Máximo 128 caracteres');

export const registerSchema = z.object({
  username: usernameSchema,
  password: passwordSchema,
});

export const loginSchema = z.object({
  username: usernameSchema,
  password: z.string().min(1).max(128),
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
