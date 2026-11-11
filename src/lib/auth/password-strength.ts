// Atarama Account — reglas de contraseña y medidor de fuerza.
//
// FUENTE ÚNICA compartida por el cliente (checklist y medidor del formulario)
// y el servidor (passwordSchema en validation.ts): no pueden divergir.

export const MIN_PASSWORD_LENGTH = 8;
// 72 y no más: bcrypt SOLO evalúa los primeros 72 bytes y el resto los ignora
// en silencio. Un máximo de 128 prometería entropía que el hash no usa.
export const MAX_PASSWORD_LENGTH = 72;

export type PasswordRuleId =
  | 'length'
  | 'upper'
  | 'lower'
  | 'digit'
  | 'special'
  | 'username';

export const PASSWORD_RULES: { id: PasswordRuleId; label: string }[] = [
  { id: 'length', label: `Mínimo ${MIN_PASSWORD_LENGTH} caracteres` },
  { id: 'upper', label: 'Al menos una mayúscula' },
  { id: 'lower', label: 'Al menos una minúscula' },
  { id: 'digit', label: 'Al menos un número' },
  { id: 'special', label: 'Al menos un carácter especial' },
  { id: 'username', label: 'Que no contenga tu username' },
];

const CHECKS: Record<Exclude<PasswordRuleId, 'username'>, (p: string) => boolean> = {
  length: (p) => p.length >= MIN_PASSWORD_LENGTH,
  upper: (p) => /[A-Z]/.test(p),
  lower: (p) => /[a-z]/.test(p),
  digit: (p) => /[0-9]/.test(p),
  special: (p) => /[^A-Za-z0-9]/.test(p),
};

/** ¿Cumple una regla concreta? (la de username se compara en minúsculas) */
export function passesRule(id: PasswordRuleId, password: string, username?: string): boolean {
  if (id === 'username') {
    return !username || !password.toLowerCase().includes(username.toLowerCase());
  }
  return CHECKS[id](password);
}

/** Ids de las reglas que NO cumple (checklist del formulario y errores del servidor). */
export function failedRules(password: string, username?: string): PasswordRuleId[] {
  return PASSWORD_RULES.filter((r) => !passesRule(r.id, password, username)).map((r) => r.id);
}

/** Fuerza estimada 0-5: longitud + variedad de tipos de carácter. */
export function passwordScore(password: string): number {
  if (!password) return 0;
  const variety = (['upper', 'lower', 'digit', 'special'] as const).filter((id) =>
    passesRule(id, password),
  ).length;

  let score = 0;
  if (password.length >= MIN_PASSWORD_LENGTH) score += 1;
  if (password.length >= 12) score += 1;
  if (variety >= 3) score += 1;
  if (variety === 4) score += 1;
  if (password.length >= 16 && variety === 4) score += 1;
  return score;
}

/** Etiqueta y colores del medidor por puntuación (índice = score 0-5). */
export const STRENGTH_LEVELS = [
  { label: 'Muy débil', bar: 'bg-red-500', text: 'text-red-600' },
  { label: 'Débil', bar: 'bg-red-400', text: 'text-red-500' },
  { label: 'Aceptable', bar: 'bg-orange-500', text: 'text-orange-600' },
  { label: 'Buena', bar: 'bg-amber-500', text: 'text-amber-600' },
  { label: 'Fuerte', bar: 'bg-emerald-500', text: 'text-emerald-600' },
  { label: 'Excelente', bar: 'bg-emerald-600', text: 'text-emerald-700 font-semibold' },
] as const;
