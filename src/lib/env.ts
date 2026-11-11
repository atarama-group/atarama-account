// Atarama Account — carga de variables de entorno (solo 2: DATABASE_URL, AUTH_SECRET)
//
// En local, `.env` SIEMPRE gana (ignora variables heredadas del sistema).
// En producción no existe archivo .env: se usan las variables del sistema tal cual.
// Se lee el archivo en cada llamada: si cambias .env, la app lo pilla al instante.
import { readFileSync } from 'fs';
import path from 'path';

export function loadEnv(): void {
  const file = path.join(process.cwd(), '.env');
  let raw: string;
  try {
    raw = readFileSync(file, 'utf8');
  } catch {
    return; // sin .env (producción): no hay nada que cargar
  }

  for (const line of raw.split('\n')) {
    const match = line.match(/^\s*(DATABASE_URL|AUTH_SECRET)\s*=\s*"?(.*?)"?\s*$/);
    if (match && match[2]) process.env[match[1]] = match[2];
  }
}

/** Lanza error claro si falta una variable obligatoria. */
export function requireEnv(key: 'DATABASE_URL' | 'AUTH_SECRET'): string {
  loadEnv();
  const value = process.env[key];
  if (!value) throw new Error(`Falta la variable de entorno ${key} (revisa .env)`);
  return value;
}
