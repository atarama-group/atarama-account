// Atarama Account — roles de cuenta
//
// Filosofía: pocos roles y claros. En la BD la columna es un string validado
// aquí, así que añadir un rol nuevo = añadirlo a ROLES (sin migración).
//
// Escalera (de más a menos):
//   owner   — el dueño (bootstrap: SOLO scripts/seed-owner.mjs escribe a la
//             BD con este rol; el registro público rechaza "owner" desde v6.8,
//             salvo ALLOW_OWNER_CLAIM=1 para re-sembrar a propósito)
//   admin   — confianza alta: gestión de usuarios y configuración (panel futuro)
//   support — primera línea: atiende a los usuarios y escala a los admins
//   user    — cuenta normal
//
// El resto de roles se asignan desde el panel de administración (futuro) o
// con seed-owner.mjs.

export const ROLES = ['owner', 'admin', 'support', 'user'] as const;
export type Role = (typeof ROLES)[number];

/** Único username que arranca como owner al registrarse. */
export const OWNER_USERNAME = 'owner';

export const DEFAULT_ROLE: Role = 'user';

/** Rol que le toca a un username en el momento de crear su cuenta. SOLO se
 *  usa en el registro: la promoción a owner por username exige además
 *  ALLOW_OWNER_CLAIM=1 (gate en register/route.ts desde v6.8). */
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

/** La configuración de infraestructura (Admin · Email) es cosa del owner y los
 *  admins: el soporte no la ve en la barra lateral y la API le devuelve 403. */
export function canManageConfig(role: string | null): boolean {
  return role === 'owner' || role === 'admin';
}

/** Escribir la configuración de infraestructura (guardar credenciales del
 *  proveedor de email, registrar/revocar apps hermanas en Admin ·
 *  Aplicaciones): SOLO el owner. Los admins ven y consultan, no tocan. */
export function canManageApps(role: string | null): boolean {
  return role === 'owner';
}

/** Staff: los roles que no son cuentas normales ("los que no son usuarios").
 *  Solo ellos ven la sección Admin de la barra lateral y sus páginas. */
export function isAdminRole(value: string | null | undefined): boolean {
  return value !== null && value !== undefined && value !== 'user' && isRole(value);
}

/** Privilegio de GESTIÓN de cuentas (editar usuario/correo/contraseña y
 *  manejar sus sesiones): owner y admin. El soporte ve el listado, pero no
 *  toca: "eso lo pueden hacer admins y owners". */
export function canManageUsers(role: string | null | undefined): boolean {
  return role === 'owner' || role === 'admin';
}

/** ¿Puede `actorRole` editar la cuenta cuyo rol es `targetRole`?
 *  owner: edita a cualquiera (incluidos otros owners).
 *  admin: edita a admins, soporte y usuarios, JAMÁS a un owner. */
export function canEditTarget(
  actorRole: string | null | undefined,
  targetRole: string,
): boolean {
  if (!canManageUsers(actorRole)) return false;
  return !(targetRole === 'owner' && actorRole !== 'owner');
}

/** ¿Puede `actorRole` ASIGNAR el rol `newRole` a una cuenta?
 *  owner: puede asignar cualquier rol del escalafón, incluso owner.
 *  admin: solo puede asignar soporte y usuario — JAMÁS admin ni owner
 *  ("los admins no podrán dar de admin ni owner"). */
export function canAssignRole(
  actorRole: string | null | undefined,
  newRole: string,
): boolean {
  if (!canManageUsers(actorRole)) return false;
  if (!isRole(newRole)) return false;
  if (actorRole === 'owner') return true;
  return newRole === 'support' || newRole === 'user';
}

/** ¿Puede `actorRole` SUSPENDER (o reactivar) la cuenta cuyo rol es
 *  `targetRole`? owner: admins, soporte y usuarios — JAMÁS a un owner (ni a
 *  sí mismo: la suya es owner). admin: solo soporte y usuario — los admins
 *  NO se suspenden entre ellos. El propio actor tampoco (lo bloquea la ruta). */
export function canSuspendTarget(
  actorRole: string | null | undefined,
  targetRole: string,
): boolean {
  if (!canManageUsers(actorRole)) return false;
  if (targetRole === 'owner') return false;
  if (actorRole === 'owner') return true;
  return targetRole === 'support' || targetRole === 'user';
}
