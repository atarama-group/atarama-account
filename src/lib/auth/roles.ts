// Atarama Account — roles de cuenta
//
// Filosofía: pocos roles y claros. En la BD la columna es un string validado
// aquí, así que añadir un rol nuevo = añadirlo a ROLES (sin migración).
//
// Bootstrap: quien registra el username "admin" nace owner. Es la ÚNICA cuenta
// que arranca como owner; el resto de roles se asignarán desde un panel de
// administración (futuro) o con scripts/seed-owner.mjs.

export const ROLES = ['owner', 'user'] as const;
export type Role = (typeof ROLES)[number];

/** Único username que arranca como owner al registrarse. */
export const OWNER_USERNAME = 'admin';

export const DEFAULT_ROLE: Role = 'user';

/** Rol que le toca a un username en el momento de crear su cuenta. */
export function roleForUsername(username: string): Role {
  return username === OWNER_USERNAME ? 'owner' : DEFAULT_ROLE;
}

/** Etiquetas para la UI. */
export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Owner',
  user: 'Usuario',
};

/** Validación defensiva: nada entra en la BD sin estar en ROLES. */
export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}
