// Atarama Account — Libro de Reclamaciones VIRTUAL (público, /reclamaciones).
// Obligación del art. 149 del Código de Protección y Defensa del Consumidor
// y su Reglamento (D.S. 011-2011-PCM, mod. D.S. 009-2014-PCM): todo proveedor
// pone el libro a disposición de SUS CONSUMIDORES, registrado o no — por eso
// esta página es pública y el formulario no pide sesión. El cartel y la
// leyenda que muestra el Reglamento van impresas aquí.
import { ScrollText } from 'lucide-react';
import { ReclamacionesForm } from '@/components/reclamaciones/reclamaciones-form';
import { SiteFooter } from '@/components/site-footer';

export const metadata = {
  title: 'Libro de Reclamaciones — Atarama Group',
  description:
    'Presenta tu reclamo o queja en el Libro de Reclamaciones virtual de Atarama Group (Ley N.º 29571).',
};

export default function ReclamacionesPage() {
  return (
    <div className="flex min-h-screen flex-col">
      <div className="mx-auto w-full max-w-3xl flex-1 px-4 py-10 sm:px-6">
        {/* El cartel del libro: el Reglamento exige que esté visible y con los
            datos del proveedor. */}
        <div className="rounded-xl border-2 border-slate-800 bg-white px-6 py-5 text-slate-900 shadow-sm">
          <h1 className="flex items-center gap-2 text-2xl font-black uppercase tracking-wide">
            <ScrollText className="size-6" aria-hidden />
            Libro de Reclamaciones
          </h1>
          <p className="mt-1 text-xs uppercase tracking-widest text-slate-500">
            La Ley N.º 29571, Código de Protección y Defensa del Consumidor, dispone la existencia
            de este libro. ¿Deseas dejar uno?{' '}
            <strong>El Libro de Reclamaciones se encuentra a su disposición.</strong>
          </p>
          <div className="mt-3 grid gap-1 text-sm">
            <p>
              <strong>Proveedor:</strong> Omar Antonio Atarama Chanduví («Atarama Group»)
            </p>
            <p>
              <strong>RUC:</strong> 10713187548
            </p>
            <p>
              <strong>Domicilio:</strong> Perú — servicio digital (Atarama Account)
            </p>
          </div>
        </div>

        <h2 className="mt-8 text-xl font-bold">Cómo funciona</h2>
        <ol className="mt-3 list-decimal space-y-1.5 pl-5 text-sm leading-relaxed text-muted-foreground">
          <li>Llenas el formulario de abajo con tus datos y el hecho que reclamas.</li>
          <li>Recibes una <strong>constancia con tu código de presentación</strong>: guárdala.</li>
          <li>Evaluamos tu caso y registramos nuestra respuesta formal en el libro.</li>
          <li>
            Te la notificamos al correo que dejaste. Plazo máximo: <strong>30 días calendario</strong>{' '}
            para un reclamo y <strong>15 días calendario</strong> para una queja (si necesitamos más
            tiempo por tu caso concreto, te lo comunicamos y quedó anotado en el libro).
          </li>
        </ol>

        <div className="mt-4 rounded-lg border border-amber-200 bg-amber-50 p-3 text-sm text-amber-900">
          <strong>Leyenda obligatoria:</strong> la formulación del reclamo no impide acudir a otras
          vías de solución de controversias ni es requisito previo para interponer una denuncia
          ante el <strong>INDECOPI</strong>.
        </div>

        <h2 className="mt-8 text-xl font-bold">Reclamo o queja</h2>
        <p className="mt-2 text-sm leading-relaxed text-muted-foreground">
          <strong>Reclamo</strong>: disconformidad con el producto o el servicio (por ejemplo, una
          recarga que no se acreditó). <strong>Queja</strong>: disconformidad con la atención al
          público (por ejemplo, cómo te trataron al resolver un caso).
        </p>

        <ReclamacionesForm />
      </div>
      <SiteFooter />
    </div>
  );
}
