// Atarama Account — configuración del servicio de envío de email (lado servidor).
//
// Solo este módulo toca la tabla EmailConfig. Reglas:
//   · Las variables de UN proveedor viajan juntas en UN JSON cifrado con
//     secret-box (AES-256-GCM, clave derivada de AUTH_SECRET): un dump de la
//     BD no entrega API keys ni contraseñas SMTP.
//   · Los secretos JAMÁS vuelven al cliente: el GET los resume enmascarados y
//     el PUT acepta el campo vacío como "conservar el guardado" (el navegador
//     no tiene la clave, así que no puede reenviarla).
//   · `active` es EXCLUSIVO: activar un proveedor apaga a los demás.
import { db } from '@/lib/db';
import { sealSecret, openSecret } from '@/lib/auth/secret-box';
import { envProvider } from './env-credentials';
import { EMAIL_PROVIDERS, providerSpec, type EmailProviderId } from './providers';

export type EmailValues = Record<string, string | number | boolean>;

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const MAX_TEXT = 254;

/** Enmascara un secreto para mostrarlo: re_8kQz… con los últimos 4 visibles. */
export function maskSecret(v: string): string {
  if (v.length < 12) return '••••';
  return `${v.slice(0, 4)}••••${v.slice(-4)}`;
}

type MergeResult =
  | { ok: true; values: EmailValues }
  | { ok: false; error: string };

/** Valida los valores entrantes contra la especificación del proveedor y los
 *  fusiona con la configuración guardada. Un campo secreto vacío o ausente
 *  significa "sin cambios" (solo posible si ya hay algo guardado). Devuelve
 *  los valores finales o el error del primer campo que falla. */
export function mergeEmailValues(
  provider: EmailProviderId,
  incoming: unknown,
  existing: EmailValues | null,
): MergeResult {
  const spec = providerSpec(provider);
  if (!spec) return { ok: false, error: 'Proveedor desconocido.' };
  if (typeof incoming !== 'object' || incoming === null) {
    return { ok: false, error: 'Faltan las variables de configuración.' };
  }
  const raw = incoming as Record<string, unknown>;
  const out: EmailValues = {};

  for (const f of spec.fields) {
    const given = raw[f.key];

    if (f.type === 'checkbox') {
      out[f.key] = given === true || given === 'true';
      continue;
    }

    if (f.type === 'number') {
      const n = typeof given === 'number' ? given : Number(String(given ?? '').trim());
      if (!Number.isInteger(n) || n < 1 || n > 65535) {
        return { ok: false, error: `${f.label}: debe ser un puerto entre 1 y 65535.` };
      }
      out[f.key] = n;
      continue;
    }

    const s = typeof given === 'string' ? given.trim() : '';

    if (f.secret) {
      // Vacío = conservar el secreto guardado (si lo hay).
      if (s === '') {
        const cur = existing?.[f.key];
        if (typeof cur === 'string' && cur !== '') {
          out[f.key] = cur;
          continue;
        }
        if (f.required) {
          return { ok: false, error: `${f.label}: es obligatoria la primera vez.` };
        }
        out[f.key] = '';
        continue;
      }
      if (f.pattern && !f.pattern.test(s)) {
        return { ok: false, error: `${f.label} ${f.patternHint ?? 'no tiene el formato esperado.'}` };
      }
      if (s.length > 500) return { ok: false, error: `${f.label}: demasiado larga.` };
      out[f.key] = s;
      continue;
    }

    // Texto normal (host, usuario SMTP, remitente…).
    if (s === '' && f.required) {
      return { ok: false, error: `${f.label}: es obligatorio.` };
    }
    if (s !== '') {
      if (f.pattern && !f.pattern.test(s)) {
        return { ok: false, error: `${f.label} ${f.patternHint ?? 'no tiene el formato esperado.'}` };
      }
      if (f.key === 'fromEmail' && !EMAIL_RE.test(s)) {
        return { ok: false, error: `${f.label}: no parece un correo válido.` };
      }
      if (s.length > MAX_TEXT) {
        return { ok: false, error: `${f.label}: máximo ${MAX_TEXT} caracteres.` };
      }
    }
    out[f.key] = s;
  }

  return { ok: true, values: out };
}

/** Resumen de una fila para el tile: lo suficiente para saber QUÉ hay guardado
 *  sin revelar el secreto ("re_8kQz••••x7Kf · hola@atarama.com"). */
function summaryFor(provider: EmailProviderId, v: EmailValues): string {
  if (provider === 'smtp') {
    return `${String(v.host ?? '?')}:${String(v.port ?? '?')} · ${String(v.fromEmail ?? '')}`;
  }
  const key = typeof v.apiKey === 'string' ? v.apiKey : '';
  return `${maskSecret(key)} · ${String(v.fromEmail ?? '')}`;
}

export interface EmailProviderStatus {
  id: string;
  configured: boolean;
  active: boolean;
  summary: string;
  /** SOLO los campos no secretos (para precargar el modal). */
  values: EmailValues;
  updatedAt: string | null;
  updatedBy: string;
  /** true = hay credenciales de ESTE proveedor en el entorno (.env/variables
   *  del sistema): el envío funciona aunque aquí no haya nada guardado. */
  envConfigured: boolean;
  /** Resumen enmascarado de lo detectado en el entorno ("re_8kQz••••x7Kf"). */
  envSummary: string;
}

/** Estado de los tres proveedores, en el orden de las tarjetas. */
export async function getEmailStatus(): Promise<EmailProviderStatus[]> {
  const rows = await db.emailConfig.findMany();
  const byProvider = new Map(rows.map((r) => [r.provider, r]));
  const env = envProvider();
  const envValues = env?.values ?? null;

  return EMAIL_PROVIDERS.map((spec) => {
    const row = byProvider.get(spec.id);
    let values: EmailValues | null = null;
    if (row) {
      try {
        const parsed: unknown = JSON.parse(openSecret(row.dataEnc));
        if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
          values = parsed as EmailValues;
        }
      } catch {
        values = null; // blob corrupto o AUTH_SECRET rotado: se ve como sin configurar
      }
    }

    // Al cliente solo salen los campos NO secretos ya guardados.
    const publicValues: EmailValues = {};
    if (values) {
      for (const f of spec.fields) {
        if (!f.secret && values[f.key] !== undefined) publicValues[f.key] = values[f.key];
      }
    }

    // Credenciales de este proveedor detectadas en el entorno (.env). Se
    // resumen con el mismo enmascarado que la BD (la cruda nunca sale).
    const envForProvider = env && env.id === spec.id ? envValues : null;
    const envSummary = envForProvider
      ? spec.id === 'smtp'
        ? `${String(envForProvider.host ?? '?')}:${String(envForProvider.port ?? '?')} · ${String(envForProvider.fromEmail ?? '')}`
        : `${maskSecret(String(envForProvider.apiKey ?? ''))} · ${String(envForProvider.fromEmail ?? '')}`
      : '';

    return {
      id: spec.id,
      configured: values !== null,
      active: row?.active ?? false,
      summary: values ? summaryFor(spec.id, values) : '',
      values: publicValues,
      updatedAt: row?.updatedAt?.toISOString() ?? null,
      updatedBy: row?.updatedBy ?? '',
      envConfigured: envForProvider !== null,
      envSummary,
    };
  });
}

/** Guarda (o fusiona) la configuración de un proveedor. Devuelve el error del
 *  campo si la validación falla; nunca el contenido, que no sale de aquí. */
export async function saveEmailConfig(
  provider: EmailProviderId,
  incoming: unknown,
  updatedBy: string,
): Promise<MergeResult> {
  const row = await db.emailConfig.findUnique({ where: { provider } });
  let existing: EmailValues | null = null;
  if (row) {
    try {
      const parsed: unknown = JSON.parse(openSecret(row.dataEnc));
      if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
        existing = parsed as EmailValues;
      }
    } catch {
      existing = null;
    }
  }

  const merged = mergeEmailValues(provider, incoming, existing);
  if (!merged.ok) return merged;

  const dataEnc = sealSecret(JSON.stringify(merged.values));
  await db.emailConfig.upsert({
    where: { provider },
    create: { provider, dataEnc, updatedBy },
    update: { dataEnc, updatedBy },
  });
  return { ok: true, values: merged.values };
}

/** Activa UN proveedor (exclusivo: apaga a los demás). false = no configurado. */
export async function activateEmailProvider(provider: EmailProviderId): Promise<boolean> {
  const row = await db.emailConfig.findUnique({ where: { provider } });
  if (!row) return false;
  await db.$transaction([
    db.emailConfig.updateMany({ data: { active: false } }),
    db.emailConfig.update({ where: { provider }, data: { active: true } }),
  ]);
  return true;
}

/** Borra la configuración de un proveedor. false = no había nada. */
export async function deleteEmailConfig(provider: EmailProviderId): Promise<boolean> {
  const gone = await db.emailConfig.deleteMany({ where: { provider } });
  return gone.count > 0;
}
