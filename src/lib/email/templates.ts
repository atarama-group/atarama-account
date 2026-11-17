// Atarama Account — plantilla EMPRESARIAL de correo (diseño único de sistema).
//
// Un solo wrapper para todos los correos que el propio sistema envía (reset de
// contraseña, verificación de correo; el staff y las apps hermanas siguen con
// el suyo libre). Decisiones de diseño pensadas para clientes de correo reales
// (Gmail/Outlook cortan <style> y flexbox):
//   · Layout con <table> de 600 px y TODO inline (nada de clases externas).
//   · Tipografía de sistema (Segoe/Roboto/Helvetica): ninguna fuente remota.
//   · Cabecera oscura con el wordmark «Atarama Account», cuerpo blanco y
//     acento esmeralda (el mismo del área de seguridad del panel).
//   · El CTA es <a> con estilos de botón (los <button> no clican en Outlook).
//   · El código de verificación va grande, monoespaciado y con tracking.
//   · Pie legal: mensaje automático, no responder. Texto plano SIEMPRE como
//     alternativa (text) para lectores de texto y filtros antispam.
//
// Todos los valores interpolados son del propio sistema (links con tokens
// base64url, códigos de 6 dígitos); aún así escapeHtml protege el href y los
// títulos por defensa en profundidad.

function escapeHtml(v: string): string {
  return v
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export interface CorporateEmailOptions {
  /** Título del cuerpo (bajo la cabecera). */
  title: string;
  /** Párrafo de entrada. */
  intro: string;
  /** Botón de acción (enlace de recuperación, p. ej.). */
  cta?: { label: string; href: string; note?: string };
  /** Código de verificación de 6 dígitos (alternativa al botón). */
  code?: string;
  /** Nota bajo el código o el botón (expiración, etc.). */
  note?: string;
  /** Enlaces secundarios bajo el bloque de acción (p. ej. «cancelar la
   *  verificación»). Texto pequeño centrado; nunca otro botón — un solo CTA
   *  por correo para no competir con la acción principal. */
  links?: { label: string; href: string }[];
  /** Línea de cierre (qué hacer si no fuiste tú, etc.). */
  footer: string;
}

export function corporateEmail(o: CorporateEmailOptions): { html: string; text: string } {
  const title = escapeHtml(o.title);
  const intro = escapeHtml(o.intro);
  const footer = escapeHtml(o.footer);
  const note = o.note ? escapeHtml(o.note) : '';
  const year = new Date().getFullYear();

  // ── Bloque central: botón o código ────────────────────────────────────────
  let action = '';
  if (o.cta) {
    const href = escapeHtml(o.cta.href);
    const label = escapeHtml(o.cta.label);
    action = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:28px auto 0 auto;">
<tr><td style="background-color:#047857;border-radius:8px;">
<a href="${href}" style="display:inline-block;padding:14px 32px;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;font-weight:600;color:#ffffff;text-decoration:none;border-radius:8px;">${label}</a>
</td></tr></table>`;
  } else if (o.code) {
    const code = escapeHtml(o.code);
    action = `<table role="presentation" cellpadding="0" cellspacing="0" border="0" align="center" style="margin:28px auto 0 auto;">
<tr><td style="background-color:#ecfdf5;border:1px solid #a7f3d0;border-radius:8px;padding:18px 36px;">
<span style="font-family:'Consolas','Courier New',monospace;font-size:30px;font-weight:700;letter-spacing:10px;color:#065f46;">${code}</span>
</td></tr></table>`;
  }
  const noteHtml = note
    ? `<p style="margin:14px 0 0 0;text-align:center;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;color:#6b7280;">${note}</p>`
    : '';
  const linksHtml = (o.links ?? [])
    .map((l) => {
      const href = escapeHtml(l.href);
      const label = escapeHtml(l.label);
      return `<a href="${href}" style="color:#047857;text-decoration:underline;">${label}</a>`;
    })
    .join(' &nbsp;·&nbsp; ');
  const linksBlock = linksHtml
    ? `<p style="margin:18px 0 0 0;text-align:center;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;color:#6b7280;">${linksHtml}</p>`
    : '';

  // ── Texto plano (alternativa) ─────────────────────────────────────────────
  const textLines = [
    o.title,
    '',
    o.intro,
    ...(o.cta ? ['', `${o.cta.label}:`, o.cta.href] : []),
    ...(o.code ? ['', `Código: ${o.code}`] : []),
    ...(o.note ? ['', o.note] : []),
    ...(o.links ?? []).map((l) => `${l.label}: ${l.href}`),
    '',
    o.footer,
    '',
    `© ${year} Atarama — mensaje automático; no respondas a este correo.`,
  ];
  const text = textLines.join('\n');

  // ── HTML corporativo ──────────────────────────────────────────────────────
  const html = `<!DOCTYPE html>
<html lang="es">
<body style="margin:0;padding:0;background-color:#f4f4f5;">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="100%" style="background-color:#f4f4f5;padding:32px 12px;">
<tr><td align="center">
<table role="presentation" cellpadding="0" cellspacing="0" border="0" width="600" style="width:600px;max-width:100%;background-color:#ffffff;border-radius:12px;overflow:hidden;border:1px solid #e4e4e7;">
  <!-- cabecera corporativa -->
  <tr><td style="background-color:#18181b;padding:22px 40px;">
    <span style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:20px;font-weight:700;color:#ffffff;">Atarama</span>
    <span style="font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:20px;font-weight:400;color:#a1a1aa;"> Account</span>
  </td></tr>
  <!-- cuerpo -->
  <tr><td style="padding:36px 40px 8px 40px;">
    <h1 style="margin:0 0 14px 0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:22px;font-weight:700;color:#18181b;">${title}</h1>
    <p style="margin:0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:15px;line-height:1.6;color:#3f3f46;">${intro}</p>
    ${action}
    ${noteHtml}
    ${linksBlock}
  </td></tr>
  <!-- cierre -->
  <tr><td style="padding:20px 40px 28px 40px;">
    <p style="margin:0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:13px;line-height:1.6;color:#6b7280;">${footer}</p>
  </td></tr>
  <!-- pie legal -->
  <tr><td style="padding:16px 40px;border-top:1px solid #e4e4e7;background-color:#fafafa;">
    <p style="margin:0;font-family:'Segoe UI',Roboto,Helvetica,Arial,sans-serif;font-size:12px;color:#a1a1aa;">© ${year} Atarama — mensaje automático; no respondas a este correo.</p>
  </td></tr>
</table>
</td></tr>
</table>
</body>
</html>`;

  return { html, text };
}
