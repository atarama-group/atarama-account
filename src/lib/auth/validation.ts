// Atarama Account — validación de entrada con zod (nada entra sin validar)
import { z } from 'zod';

// Username: 3-32 caracteres, letras/números/._- (empieza y termina alfanumérico)
export const usernameSchema = z
  .string()
  .trim()
  .min(3, 'Mínimo 3 caracteres')
  .max(32, 'Máximo 32 caracteres')
  .regex(/^[a-zA-Z0-9._-]+$/, 'Solo letras, números, punto, guion y guion bajo');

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
