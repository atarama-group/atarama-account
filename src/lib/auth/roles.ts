// Atarama Account — roles de cuenta
//
// Filosofía: pocos roles y claros. En la BD la columna es un string validado
// aquí, así que añadir un rol nuevo = añadirlo a ROLES (sin migración).
//
// Escalera (de más a menos):
//   owner   — el dueño (bootstrap: quien registra el username "admin")
//   admin   — confianza alta: gestión de usuarios y configuración (panel futuro)
//   support — primera línea: atiende a los usuarios y escala a los admins
//   user    — cuenta normal
//
// "admin" es la ÚNICA cuenta que arranca como owner; el resto de roles se
// asignarán desde el panel de administración (futuro) o con seed-owner.mjs.

export const ROLES = ['owner', 'admin', 'support', 'user'] as const;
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
  admin: 'Admin',
  support: 'Soporte',
  user: 'Usuario',
};

/** Validación defensiva: nada entra en la BD sin estar en ROLES. */
export function isRole(value: string): value is Role {
  return (ROLES as readonly string[]).includes(value);
}
