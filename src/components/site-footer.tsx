// Atarama Account — pie de página común de las páginas públicas (privacidad,
// legal, cookies, reclamaciones): los enlaces legales y el Libro de
// Reclamaciones siempre visibles, en todas.
import Link from 'next/link';

export function SiteFooter() {
  return (
    <footer className="border-t px-4 py-6 text-center text-sm text-muted-foreground sm:px-6">
      <div className="flex flex-wrap items-center justify-center gap-x-6 gap-y-1.5">
        <Link href="/privacidad" className="underline-offset-2 hover:text-foreground hover:underline">
          Política de privacidad
        </Link>
        <Link href="/legal" className="underline-offset-2 hover:text-foreground hover:underline">
          Términos y aviso legal
        </Link>
        <Link href="/cookies" className="underline-offset-2 hover:text-foreground hover:underline">
          Política de cookies
        </Link>
        <Link href="/reclamaciones" className="underline-offset-2 hover:text-foreground hover:underline">
          Libro de reclamaciones
        </Link>
        <span>© {new Date().getFullYear()} Atarama Group</span>
      </div>
    </footer>
  );
}
