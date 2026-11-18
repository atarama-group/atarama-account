// Atarama Account — Política de privacidad (pública, /privacidad).
// Escrita con los DATOS REALES del sistema, no con una plantilla: cada dato
// que lista aquí existe en la BD y tiene una razón funcional. Perú: Ley
// N.º 29733 de Protección de Datos Personales. El usuario ejerce sus derechos
// DESDE el propio producto (export ZIP, borrado total, opt-out de correos) —
// esta página lo documenta con el nombre de la sección exacta donde se hace.
import Link from 'next/link';
import { ArrowLeft } from 'lucide-react';
import { SiteFooter } from '@/components/site-footer';

export const metadata = {
  title: 'Política de privacidad — Atarama Account',
  description:
    'Qué datos recogemos, para qué, quién puede verlos y cómo ejercer tus derechos desde el propio panel.',
};

export default function PrivacidadPage() {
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

        <h1 className="mt-4 text-3xl font-bold tracking-tight">Política de privacidad</h1>
        <p className="mt-2 text-muted-foreground">
          Escrita con los datos reales de este sistema: aquí está cada dato que la cuenta guarda,
          para qué sirve, quién puede verlo y cómo ejercer tus derechos <strong>desde el propio
          panel</strong>, sin formularios ni esperas. Última actualización: noviembre de 2026.
        </p>

        <h2 className="mt-8 text-xl font-bold">1. Responsable del tratamiento</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          <strong>Omar Antonio Atarama Chanduví</strong> («Atarama Group»), persona natural con
          negocio, <strong>RUC 10713187548</strong>, con domicilio en el Perú, es el responsable
          del tratamiento de los datos personales de esta plataforma. El tratamiento se rige por
          la <strong>Ley N.º 29733 de Protección de Datos Personales del Perú</strong> y su
          reglamento; para usuarios de la UE se aplican además las garantías del RGPD. Dudas
          sobre esta política: la pestaña <em>Soporte</em> del panel (abre un ticket y queda por
          escrito) o los canales oficiales del grupo.
        </p>

        <h2 className="mt-8 text-xl font-bold">2. Qué datos guardamos y para qué</h2>
        <p className="mt-3 text-sm text-muted-foreground">
          Nada de esta tabla es decorativo: cada fila existe porque una función del sistema la usa.
        </p>
        <div className="mt-3 overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Dato</th>
                <th className="px-4 py-2.5 font-semibold">Para qué lo usamos</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Nombre de usuario</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Identificarte en las apps del grupo y en el panel. Es público ante el staff y ante
                  las apps que autorizas.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Correo electrónico (opcional)</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Enviarte cartas del grupo (verificación, avisos). Puedes bloquear todos los
                  correos con el opt-out (sección 4).
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Contraseña y 2FA</td>
                <td className="px-4 py-3 text-muted-foreground">
                  La contraseña solo se guarda como hash salado (nunca en texto); el segundo factor
                  es un código TOTP cifrado en la BD con códigos de recuperación.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Foto de perfil (opcional)</td>
                <td className="px-4 py-3 text-muted-foreground">
                  La imagen que subas, para que las apps del grupo te reconozcan. Se guarda en la
                  misma base de datos, no en servicios externos.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Comprobantes de recarga</td>
                <td className="px-4 py-3 text-muted-foreground">
                  La foto que subes al recargar por Yape o Plin, para que el staff pueda abonar tus
                  créditos. Solo la ven tú y el staff autorizado.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Tickets de soporte</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Tus conversaciones con el soporte (mensajes y adjuntos: fotos o PDF), para atender
                  y dar seguimiento a tus casos. Viven mientras tu cuenta exista y salen en el
                  export de datos.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Créditos y movimientos</td>
                <td className="px-4 py-3 text-muted-foreground">
                  El saldo interno y su libro contable (recargas, gastos de las apps): sin él no
                  habría forma de reclamar un cobro mal hecho.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Actividad técnica</td>
                <td className="px-4 py-3 text-muted-foreground">
                  En el historial de tu cuenta: fecha y hora de accesos, IP y navegador declarado.
                  Sirve para que detects sesiones ajenas y el sistema investigue fraudes (p. ej.,
                  comprobantes falsos).
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Apps conectadas</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Qué app del grupo autorizaste y cuándo entraste por última vez, para que puedas
                  revocar el acceso en cualquier momento.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Libro de Reclamaciones</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Si presentas un reclamo o queja (también sin cuenta), guardamos tus datos de
                  contacto y el hecho reclamado para responder dentro del plazo legal: la ley
                  (art. 149 del Código del Consumidor y su Reglamento) obliga a mantener ese
                  registro ordenado. Los datos no se usan para nada más ni se comparten.
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <h2 className="mt-8 text-xl font-bold">3. Tus adjuntos: fotos y PDF que subes</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Los archivos que subes (foto de perfil, comprobante de recarga, adjuntos de un ticket de
          soporte) se validan por su <strong>contenido real</strong> — magic bytes, no por lo que
          declare tu navegador — y tienen tope de 5 MB. Viven en la base de datos del sistema, sin
          buckets de terceros ni CDNs: la única copia está en la infraestructura de Atarama Group.
          Pueden verlos únicamente tú (desde tu panel) y el staff autorizado desde el panel de
          administración, con sesión y rol verificados en cada descarga.
        </p>

        <h2 className="mt-8 text-xl font-bold">4. Tus derechos y cómo los ejercer HOY</h2>
        <div className="mt-3 overflow-x-auto rounded-xl border">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-muted/50 text-xs uppercase tracking-wide text-muted-foreground">
              <tr>
                <th className="px-4 py-2.5 font-semibold">Derecho (Ley 29733)</th>
                <th className="px-4 py-2.5 font-semibold">Dónde se ejerce en Atarama Account</th>
              </tr>
            </thead>
            <tbody className="divide-y">
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Acceso y portabilidad</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Zona de peligro → «Descargar todos mis datos»: ZIP con un JSON legible (cuenta,
                  sesiones, actividad, créditos, comprobantes, soporte, apps y notificaciones de
                  apps) más tus fotos y PDF como archivos.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Rectificación</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Panel → Perfil (foto, correo) y Seguridad (contraseña, 2FA). Para datos que el
                  sistema no deja editar, abre un ticket de soporte.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Cancelación / supresión</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Zona de peligro → «Eliminar mi cuenta»: borra TODO (perfil, adjuntos, créditos,
                  sesiones, soporte, actividad) en una sola operación atómica. No hay basura
                  residual de tus archivos.
                </td>
              </tr>
              <tr className="align-top">
                <td className="px-4 py-3 font-medium">Oposición (correos)</td>
                <td className="px-4 py-3 text-muted-foreground">
                  Panel → la opción de bloqueo de correos: con el opt-out activo, ningún envío del
                  grupo te llega (filtro central aplicado a todos los envíos).
                </td>
              </tr>
            </tbody>
          </table>
        </div>

        <h2 className="mt-8 text-xl font-bold">5. Qué NO hacemos con tus datos</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          No vendemos ni alquilamos datos. No hay analítica de terceros ni publicidad ni píxeles de
          rastreo (tampoco cookies: la política de cookies lo detalla). No usamos tus adjuntos para
          ningún fin distinto del que los subiste. Los únicos terceros que intervienen son los que
          el servicio necesita para funcionar: el procesador de pagos de las recargas
          (MercadoPago), el proveedor que entrega los correos cuando no has activado el opt-out, y
          las apps del grupo cuando les autorizas — y solo con el permiso que tú concedes.
        </p>

        <h2 className="mt-8 text-xl font-bold">6. Seguridad</h2>
        <p className="mt-3 text-sm leading-relaxed text-muted-foreground">
          Las sesiones viajan en una cookie httpOnly, Secure y SameSite (el JavaScript no puede
          leerla); las acciones sensibles (borrar cuenta, cambiar 2FA) exigen reautenticación;
          hay verificación en dos pasos con códigos de recuperación; cada respuesta lleva cabeceras
          de seguridad (anti-clickjacking, anti-sniffing, HSTS y una política de contenido que
          prohíbe embeber la app, objetos externos y formularios hacia otros dominios) y, en las
          páginas, los scripts solo ejecutan con un nonce generado en cada petición, de modo que
          un script inyectado no corre; y las
          descargas de adjuntos verifican sesión, propiedad del archivo y rol del staff en cada
          petición. El historial de actividad y las sesiones revocadas se purgan automáticamente
          por retención; las notificaciones de apps se purgan a los 180 días; el resto vive
          mientras tu cuenta exista y muere con ella.
        </p>

        <p className="mt-10 border-t pt-6 text-sm text-muted-foreground">
          Cambios a esta política se publican en esta misma página. Si un cambio fuera
          sustantivo, se avisará además por los canales del grupo antes de aplicar.
        </p>
      </div>
      <SiteFooter />
    </div>
  );
}
