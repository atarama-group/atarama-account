// Vista previa de la plantilla corporativa de correo (diseño empresarial):
// genera los dos correos del sistema (reset de contraseña + código de
// verificación) con datos de ejemplo y los guarda como HTML autónomos.
// Uso: bun scripts/preview-emails.ts
import { writeFileSync, mkdirSync } from 'fs';
import { corporateEmail } from '../src/lib/email/templates.ts';

mkdirSync('/tmp/email-preview', { recursive: true });

const reset = corporateEmail({
  title: 'Crea una contraseña nueva',
  intro:
    'Recibimos una solicitud para restablecer la contraseña de tu cuenta de Atarama Account. Para continuar, pulsa el botón de abajo:',
  cta: { label: 'Crear una contraseña nueva', href: 'https://cuenta.atarama.com/recuperar?token=ejemplo123' },
  note: 'El enlace vence en 30 minutos y funciona una sola vez.',
  footer:
    'Si no fuiste tú, ignora este correo: tu contraseña sigue igual y sin el enlace nadie puede cambiarla. Al crear la contraseña nueva se cierran todas las sesiones abiertas de tu cuenta.',
});

const verify = corporateEmail({
  title: 'Verifica tu correo electrónico',
  intro:
    'Usa este código para confirmar tu correo y activar la recuperación de tu cuenta. Confírmalo en el panel, en Seguridad → Recuperación de cuenta:',
  code: '482913',
  note: 'El código vence en 10 minutos y funciona una sola vez.',
  footer:
    'Si no fuiste tú, ignora este mensaje: tu correo no se verificará y puedes cambiarlo desde el panel cuando quieras.',
});

writeFileSync('/tmp/email-preview/reset.html', reset.html);
writeFileSync('/tmp/email-preview/verify.html', verify.html);
console.log('previews ok');
