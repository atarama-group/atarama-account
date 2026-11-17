// Atarama Account — carga de variables de entorno (permitidas, en lista blanca)
//
// En local, `.env` SIEMPRE gana (ignora variables heredadas del sistema).
// En producción no existe archivo .env: se usan las variables del sistema tal cual.
// Se lee el archivo en cada llamada: si cambias .env, la app lo pilla al instante.
//
// Además de DATABASE_URL y AUTH_SECRET, la lista blanca incluye las
// CREDENCIALES DE PROVEEDORES del grupo: si el owner prefiere ponerlas en el
// entorno en vez de en Admin · Email / Admin · Pagos, la app las detecta y
// funcionan sin tocar el panel (send.ts / payments.ts hacen el fallback):
//   RESEND_API_KEY, RESEND_FROM_EMAIL, RESEND_FROM_NAME
//   BREVO_API_KEY,  BREVO_FROM_EMAIL,  BREVO_FROM_NAME
//   SMTP_HOST, SMTP_PORT, SMTP_SECURE, SMTP_USERNAME, SMTP_PASSWORD,
//   SMTP_FROM_EMAIL, SMTP_FROM_NAME
//   MERCADOPAGO_ACCESS_TOKEN (alias MP_ACCESS_TOKEN, MERCADO_PAGO_ACCESS_TOKEN)
import { readFileSync } from 'fs';
import path from 'path';

const ALLOWED_ENV_KEYS = [
  'DATABASE_URL',
  'AUTH_SECRET',
  // Origen público de la app (auditoría v6.4): con él, los enlaces de los
  // correos de recuperación usan SIEMPRE tu dominio — sin él se derivan del
  // host de la petición (Vercel/VPS sin config; en producción conviene fijarlo
  // para que un Host manipulado no meta su dominio en el correo).
  'APP_URL',
  'RESEND_API_KEY', 'RESEND_FROM_EMAIL', 'RESEND_FROM_NAME',
  'BREVO_API_KEY', 'BREVO_FROM_EMAIL', 'BREVO_FROM_NAME',
  'SMTP_HOST', 'SMTP_PORT', 'SMTP_SECURE', 'SMTP_USERNAME', 'SMTP_PASSWORD',
  'SMTP_FROM_EMAIL', 'SMTP_FROM_NAME',
  'MERCADOPAGO_ACCESS_TOKEN', 'MP_ACCESS_TOKEN', 'MERCADO_PAGO_ACCESS_TOKEN',
] as const;

export function loadEnv(): void {
  const file = path.join(process.cwd(), '.env');
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return; // sin .env (producción): no hay nada que cargar
  }

  for (const line of raw.split('\n')) {
    const match = line.match(/^\s*([A-Z_]+)\s*=\s*"?(.*?)"?\s*$/);
    if (match && match[2] && (ALLOWED_ENV_KEYS as readonly string[]).includes(match[1])) {
      process.env[match[1]] = match[2];
    }
  }
}

/** Lanza error claro si falta una variable obligatoria. */
export function requireEnv(key: 'DATABASE_URL' | 'AUTH_SECRET'): string {
  loadEnv();
  const value = process.env[key];
  if (!value) throw new Error(`Falta la variable de entorno ${key} (revisa .env)`);
  return value;
}
