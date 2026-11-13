// Atarama Account — credenciales de email del ENTORNO (fallback de Admin · Email).
//
// El owner puede poner las credenciales del correo del grupo en el .env o en
// las variables del sistema en vez de en el panel: RESEND_API_KEY (+ from),
// BREVO_API_KEY (+ from) o un SMTP completo. Este módulo las DETECTA.
//   · Prioridad: lo guardado en BD (Admin · Email) SIEMPRE gana; el entorno es
//     el fallback cuando no hay proveedor activo o el blob es ilegible.
//   · SMTP completo exige host+usuario+contraseña+remitente: incompleto = no hay.
//   · Solo lectura para el panel: el estado se MUESTRA ("detectado en el
//     entorno") pero se activa/borra desde la configuración de la BD.
// loadEnv() hace el merge del .env local a process.env antes de leer.
import { loadEnv } from '@/lib/env';
import type { EmailProviderId } from './providers';
import type { EmailValues } from './config';

export function envProvider(): {
  id: EmailProviderId;
  values: EmailValues;
} | null {
  loadEnv();
  const str = (k: string) => process.env[k]?.trim() ?? '';
  if (str('RESEND_API_KEY')) {
    return {
      id: 'resend',
      values: {
        apiKey: str('RESEND_API_KEY'),
        fromEmail: str('RESEND_FROM_EMAIL') || 'noreply@atarama.com',
        fromName: str('RESEND_FROM_NAME') || 'Atarama',
      },
    };
  }
  if (str('BREVO_API_KEY')) {
    return {
      id: 'brevo',
      values: {
        apiKey: str('BREVO_API_KEY'),
        fromEmail: str('BREVO_FROM_EMAIL') || 'noreply@atarama.com',
        fromName: str('BREVO_FROM_NAME') || 'Atarama',
      },
    };
  }
  if (str('SMTP_HOST') && str('SMTP_USERNAME') && str('SMTP_PASSWORD') && str('SMTP_FROM_EMAIL')) {
    const port = Number(str('SMTP_PORT') || '587');
    return {
      id: 'smtp',
      values: {
        host: str('SMTP_HOST'),
        port: Number.isInteger(port) && port >= 1 && port <= 65535 ? port : 587,
        secure: str('SMTP_SECURE') === 'true' || str('SMTP_SECURE') === '1',
        username: str('SMTP_USERNAME'),
        password: str('SMTP_PASSWORD'),
        fromEmail: str('SMTP_FROM_EMAIL'),
        fromName: str('SMTP_FROM_NAME') || 'Atarama',
      },
    };
  }
  return null;
}
