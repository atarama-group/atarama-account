// Atarama Account — nombre de la cookie de sesión (fuente única).
//
// En producción lleva el prefijo __Host-: el navegador EXIGE que una cookie
// así sea Secure, con Path=/ y SIN atributo Domain, y además rechaza que un
// subdominio la plante. Es el máximo candado que las cookies ofrecen hoy:
// ni un subdominio comprometido puede fijarla ni sobrescribirla.
// Todos los requisitos ya los cumple cómo se guarda (session.ts): secure en
// producción, path '/', sin domain, y Vercel es siempre HTTPS.
//
// En desarrollo (http://localhost) __Host- sería rechazada por exigir Secure,
// así que ahí conserva el nombre simple.
export const SESSION_COOKIE =
  process.env.NODE_ENV === 'production' ? '__Host-atarama_session' : 'atarama_session';
