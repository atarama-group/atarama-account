// Atarama Account — Política de cookies (pública, /cookies).
// Basada en los DATOS REALES del sistema, no en una plantilla: el sistema usa
// exactamente UNA cookie (la sesión) y nada más — esta página lo documenta y
// explica qué pasaría si el usuario rechaza incluso esa.
// Enlazada desde el aviso de cookies del layout raíz. El botón de re-elección
// es cliente (CookieConsentReset); el resto es estático sin JS.
import Link from 'next/link';
import { ArrowLeft, ShieldCheck } from 'lucide-react';
import { CookieConsentReset } from '@/components/cookie-banner';
import { SiteFooter } from '@/components/site-footer';

export const metadata = {
  title: 'Política de cookies — Atarama Account',
  description: 'Las cookies que usamos (una) y las que no (todas las demás).',
};

export default function CookiesPage() {
  return (
    <div className="mx-auto max-w-3xl px-4 py-10 sm:px-6">
      <Link
        href="/"
        className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
      >
        <ArrowLeft className="size-4" aria-hidden />
        Volver a la portada
      </Link>

      <h1 className="mt-4 text-3xl font-bold tracking-tight">Política de cookies</h1>
      <p className="mt-2 text-muted-foreground">
        Escrita con los datos reales de este sistema: usamos <strong>una</strong> cookie y te
        explicamos por qué no hay más, qué pasaría si la rechazas y cómo cambiar tu elección.
      </p>

      <h2 className="mt-8 text-xl font-bold">1. Las cookies que usamos: exactamente una</h2>
      <div className="mt-3 overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Cookie</th>
              <th className="px-4 py-2.5 font-semibold">Para qué</th>
              <th className="px-4 py-2.5 font-semibold">Detalles</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            <tr className="align-top">
              <td className="px-4 py-3 font-mono text-xs">
                __Host-atarama_session
                <span className="block text-muted-foreground">(desarrollo: atarama_session)</span>
              </td>
              <td className="px-4 py-3">
                Mantenerte identificado mientras usas Atarama Account: el panel, las secciones de
                seguridad, tus créditos y el acceso a las apps hermanas del grupo.
              </td>
              <td className="px-4 py-3 text-muted-foreground">
                Contiene un token JWT firmado con un identificador de sesión (no guarda tu
                contraseña ni datos de tarjeta). <strong>httpOnly</strong>: el JavaScript del
                navegador no puede leerla. <strong>Secure</strong>: solo viaja por HTTPS.{' '}
                <strong>SameSite=Lax</strong>: los sitios externos no pueden usarla. Duración: 7
                días o hasta que cierres sesión. Primera persona: la pone y la lee únicamente el
                dominio de Atarama Account (el prefijo __Host- prohíbe que un subdominio la
                plantee).
              </td>
            </tr>
          </tbody>
        </table>
      </div>

      <h2 className="mt-8 text-xl font-bold">2. Las cookies que NO usamos (y nunca usamos)</h2>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Para que no tengas que confiar a ciegas: <strong>no</strong> usamos cookies de analítica
        (Google Analytics ni similares), <strong>no</strong> usamos cookies de publicidad o
        remarketing, <strong>no</strong> usamos píxeles de rastreo ni huellas del dispositivo,{' '}
        <strong>no</strong> compartimos datos con terceros de publicidad y <strong>no</strong>{' '}
        usamos cookies de redes sociales. Si algún día esto cambiara, se actualizaría esta página
        ANTES de instalar cualquier cookie nueva y el aviso volvería a preguntarte.
      </p>

      <h2 className="mt-8 text-xl font-bold">3. ¿Por qué no se pide permiso para la cookie de sesión?</h2>
      <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
        Porque es una cookie <strong>estrictamente necesaria</strong>: sin ella no existe la
        función principal del sitio (mantener una sesión iniciada de forma segura). Las normas que
        regulan las cookies — la Ley N.º 29733 de Protección de Datos Personales del Perú y su
        reglamento, y para visitantes de la UE la Directiva ePrivacy (2002/58/CE, art. 5.3) junto
        con el RGPD — eximen de consentimiento a las cookies estrictamente necesarias; las de
        analítica y publicidad NO están exentas, y por eso no las usamos. Mostramos el aviso igual,
        por transparencia y para que elijas informado.
      </p>

      <h2 className="mt-8 text-xl font-bold">4. ¿Qué pasa si rechazas?</h2>
      <div className="mt-3 overflow-x-auto rounded-xl border">
        <table className="w-full min-w-[640px] text-left text-sm">
          <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
            <tr>
              <th className="px-4 py-2.5 font-semibold">Zona del sistema</th>
              <th className="px-4 py-2.5 font-semibold">Con la cookie de sesión rechazada</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            <tr className="align-top">
              <td className="px-4 py-3 font-medium">Portada y páginas públicas</td>
              <td className="px-4 py-3 text-muted-foreground">
                Funcionan igual: no necesitan cookie.
              </td>
            </tr>
            <tr className="align-top">
              <td className="px-4 py-3 font-medium">Iniciar sesión</td>
              <td className="px-4 py-3 text-muted-foreground">
                Sin cookie no hay forma de «recordarte»: cada página te vería como un desconocido.
                La sesión no puede sostenerse.
              </td>
            </tr>
            <tr className="align-top">
              <td className="px-4 py-3 font-medium">Panel de la cuenta (perfil, seguridad, 2FA, créditos)</td>
              <td className="px-4 py-3 text-muted-foreground">
                Inaccesible: toda la autenticación del sistema descansa en esa cookie.
              </td>
            </tr>
            <tr className="align-top">
              <td className="px-4 py-3 font-medium">Apps hermanas (SSO)</td>
              <td className="px-4 py-3 text-muted-foreground">
                El inicio de sesión federado del grupo usa la misma sesión: sin ella, no hay SSO.
              </td>
            </tr>
          </tbody>
        </table>
      </div>
      <p className="mt-3 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
        <strong>¿Cómo se resuelve?</strong> Si quieres usar la cuenta, la cookie de sesión debe
        aceptarse: no hay alternativa técnica segura. Guardar la sesión en la URL o en
        localStorage (las dos vías «sin cookies») las descartamos a propósito: un enlace
        compartido o un script malicioso podría robar la sesión. Si no quieres ninguna cookie,
        puedes seguir usando las páginas públicas sin cuenta — y borrar la cookie de tu navegador
        en cualquier momento equivale a cerrar la sesión.
      </p>

      <h2 className="mt-8 text-xl font-bold">5. Cambiar tu elección</h2>
      <p className="mt-3 text-sm text-muted-foreground">
        Tu respuesta al aviso se guarda en tu propio navegador (localStorage, no es una cookie).
        Puedes borrarla para que el aviso vuelva a preguntar:
      </p>
      <div className="mt-4">
        <CookieConsentReset />
      </div>

      <p className="mt-10 flex items-start gap-2 border-t pt-6 text-sm text-muted-foreground">
        <ShieldCheck className="mt-0.5 size-4 shrink-0 text-emerald-600" aria-hidden />
        Última actualización: noviembre de 2026 · Atarama Group. Dudas sobre esta política:
        escríbenos por los canales oficiales del grupo.
      </p>
      <SiteFooter />
    </div>
  );
}
