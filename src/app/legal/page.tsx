// Atarama Account — Términos del servicio y aviso legal (pública, /legal).
// Condiciones reales del sistema: qué es la cuenta, cómo funcionan los
// créditos (recarga revisada por el staff), las reglas de los adjuntos
// (comprobante falso = fraude), el soporte por tickets y la ley aplicable
// (Perú). Lo único pendiente son los datos de identificación fiscal, que
// quedan marcados en la sección 1 para que el owner los complete.
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { SiteFooter } from '@/components/site-footer';

export const metadata = {
  title: 'Términos y aviso legal — Atarama Account',
  description:
    'Las condiciones de uso de Atarama Account: la cuenta, los créditos, los comprobantes, el soporte y la ley aplicable.',
};

export default function LegalPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        <Link
          href="/"
          className="inline-flex items-center gap-1.5 text-sm font-medium text-muted-foreground hover:text-foreground"
        >
          <ArrowLeft className="size-4" aria-hidden />
          Volver a la portada
        </Link>

        <h1 className="mt-4 text-3xl font-bold tracking-tight">Términos y aviso legal</h1>
        <p className="mt-2 text-muted-foreground">
          Las condiciones de uso de Atarama Account, en lenguaje directo y sin letras pequeñas.
          Al crear una cuenta o usarla, aceptas estas condiciones. Última actualización:
          noviembre de 2026.
        </p>

        <h2 className="mt-8 text-xl font-bold">1. Titular del servicio</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Este servicio es operado por <strong>Omar Antonio Atarama Chanduví</strong> (en adelante,
          «Atarama Group» o «el grupo»), persona natural con negocio, identificada ante la SUNAT
          con el <strong>RUC 10713187548</strong>, con domicilio en el Perú. Para consultas legales
          o notificaciones: los canales oficiales del grupo o un ticket de soporte desde el panel,
          que queda registrado por escrito.
        </p>

        <h2 className="mt-8 text-xl font-bold">2. Qué es Atarama Account</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Una <strong>cuenta única</strong> para todas las aplicaciones del grupo: una sola
          identidad, un inicio de sesión con verificación en dos pasos y un saldo de créditos
          interno que las apps del grupo consumen. Al crear la cuenta se te asigna una contraseña
          segura (puedes cambiarla desde Seguridad) y tu nombre de usuario te identifica ante las
          apps y el staff.
        </p>

        <h2 className="mt-8 text-xl font-bold">3. Tu cuenta y tu responsabilidad</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Eres responsable de todo lo que ocurra bajo tu cuenta: custodia tu contraseña, activa
          la verificación en dos pasos (es gratis y tarda un minuto) y revisa la lista de sesiones
          si algo te suena raro — puedes cerrar cualquier sesión desde el panel. El staff jamás te
          pedirá tu contraseña ni un código de verificación: quien lo haga no es el staff. La
          cuenta es para personas <strong>mayores de 14 años</strong>: la Ley N.º 29733 exige el
          consentimiento de los padres o tutores para tratar los datos de menores de esa edad, y
          al marcar la casilla de aceptación al crear tu cuenta declaras cumplir este requisito.
        </p>

        <h2 className="mt-8 text-xl font-bold">4. Créditos: qué son y qué no son</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Los créditos son <strong>saldo interno</strong> del grupo: se cargan con una recarga
          (MercadoPago, o Yape/Plin con comprobante que el staff revisa y confirma) y se gastan en
          las aplicaciones del grupo con cada uso. <strong>No son dinero legal</strong>, no
          devengan, no se transfieren entre cuentas y no son reembolsables una vez acreditados,
          salvo error demostrable (un cobro que no hiciste o un abono duplicado): esos casos se
          reclaman por soporte y se corrigen en el libro. Si el sistema o el staff rechazan un
          comprobante, el dinero no enviado no genera crédito ni obligación para el grupo; reclama
          con tu banco el envío que no llegó a destino.
        </p>

        <h2 className="mt-8 text-xl font-bold">5. Reglas de lo que subes: comprobantes y adjuntos</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Solo sube tus propios archivos y solo lo necesario: fotos de comprobantes para acreditar
          una recarga, o imágenes y PDF que ayuden a entender tu ticket de soporte. El sistema
          valida el tipo real de cada archivo y su tamaño (5 MB como máximo).
          <strong> Presentar un comprobante manipulado, reutilizado o ajeno es fraude</strong>:
          lleva a la denegación del abono, la suspensión de la cuenta y, si corresponde, a las
          acciones legales que permita la ley penal peruana. Está prohibido subir contenido ilegal,
          ajeno o que no responda al trámite en curso.
        </p>

        <h2 className="mt-8 text-xl font-bold">6. Uso aceptable</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          No intentes saltarte la seguridad (robar sesiones, forzar códigos de verificación,
          automatizar el registro), no abuse del soporte con tickets repetitivos o masivos, y no
          uses las apps del grupo para actividades ilícitas. El sistema registra la actividad
          técnica de tu cuenta (fecha, IP, navegador) precisamente para poder demostrar cuándo
          alguien rompe estas reglas.
        </p>

        <h2 className="mt-8 text-xl font-bold">7. Soporte, reclamos y Libro de Reclamaciones</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Todo reclamo o consulta se tramita como <strong>ticket</strong> en la pestaña Soporte del
          panel: queda por escrito, con fecha, adjuntos y respuesta del staff en la misma
          conversación, y puedes descargar todos tus tickets desde el export de datos. No hay
          plazos garantizados de respuesta (se atiende por orden de llegada), pero cerrar un
          ticket no renuncia a tu reclamo: si el problema vuelve, abre uno nuevo y la historia
          completa queda registrada. Un reclamo de dinero se revisa contra el libro contable del
          sistema, que es el registro autorizado.
        </p>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Como consumidor, además, tienes derecho al <strong>Libro de Reclamaciones</strong> (art.
          149 del Código de Protección y Defensa del Consumidor): nuestro libro virtual está
          siempre a tu disposición en <strong>/reclamaciones</strong>, sin necesidad de cuenta ni
          sesión, con constancia de presentación (código y fecha) y respuesta formal en los
          plazos legales (30 días calendario el reclamo, 15 la queja).{' '}
          <strong>
            La formulación del reclamo no impide acudir a otras vías de solución de controversias
            ni es requisito previo para interponer una denuncia ante el INDECOPI.
          </strong>
        </p>

        <h2 className="mt-8 text-xl font-bold">8. Suspensión y cierre de cuentas</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Puedes eliminar tu cuenta cuando quieras desde la Zona de peligro: borra todo tu
          contenido de forma definitiva e irreversible. El grupo puede suspender una cuenta por
          fraude (incluido el comprobante falso), abuso del sistema o uso ilícito, sin devolución
          de créditos cuando el saldo provenga de una actividad fraudulenta. Antes de una
          suspensión por abuso, el staff dejará la causa registrada en el sistema.
        </p>

        <h2 className="mt-8 text-xl font-bold">9. Propiedad intelectual y cambios</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          El software, las marcas y los diseños de Atarama Account y las apps del grupo son
          propiedad del grupo. Estos términos pueden cambiar: la versión vigente vive siempre en
          esta página con su fecha de actualización, y los cambios sustantivos se anuncian por los
          canales oficiales antes de aplicar. Versión vigente: <strong>15 de noviembre de
          2026</strong> — es la que aceptas al crear tu cuenta, y la aceptación queda sellada con
          esa versión y fecha en tu perfil (puedes verla descargando tus datos).
        </p>

        <h2 className="mt-8 text-xl font-bold">10. Ley aplicable</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Estas condiciones se rigen por las leyes de la República del Perú, incluida la Ley
          N.º 29733 de Protección de Datos Personales y el Código Civil y de Protección y Defensa
          del Consumidor en lo aplicable. Cualquier controversia se somete a los tribunales
          competentes del Perú.
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}
