// Atarama Account — landing + modal de acceso (cliente).
// La ruta "/" (src/app/page.tsx) es un server component force-dynamic que
// monta esto: el nonce de la CSP es distinto en cada petición y solo puede
// inyectarse si el HTML se genera por petición, nunca cacheado.
'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import { Loader2 } from 'lucide-react';
import { useSession } from '@/hooks/use-session';
import { Navbar } from '@/components/landing/navbar';
import { Hero } from '@/components/landing/hero';
import { AuthModal, AuthTab } from '@/components/auth/auth-modal';
import { useToast } from '@/hooks/use-toast';

/** ¿Es un destino interno seguro para ?next=? Empieza por "/" (ruta propia),
 *  no es protocolo-relativo («//host») y SIN contrabarras: el parser de URLs
 *  trata «/\evil.com» como «//evil.com» (open redirect clásico). */
function isSafeNext(next: string): boolean {
  return next.startsWith('/') && !next.startsWith('//') && !next.includes('\\');
}

export function HomeClient() {
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<AuthTab>('login');
  const [saliendo, setSaliendo] = useState(false);
  // true desde que el login/registro tuvo éxito hasta que el navegador confirma
  // la nueva página: la navegación COMPLETA tarda (en producción, render del
  // panel con BD remota) y sin esto la landing queda congelada SIN feedback —
  // el usuario no sabe si el clic funcionó. El overlay mantiene la pantalla
  // viva (la animación CSS sigue corriendo hasta el commit del documento).
  const [entrando, setEntrando] = useState(false);
  const { username, loading, refresh, logout } = useSession();
  const { toast } = useToast();

  // ¿?next= de la federación OIDC? Si el usuario YA tiene sesión, sigue el
  // camino sin tocar la contraseña; si no, tras el login el handleAuthed lo
  // manda al mismo sitio.
  useEffect(() => {
    if (loading || !username) return;
    const next = new URLSearchParams(window.location.search).get('next') ?? '';
    if (isSafeNext(next)) {
      // Navegación COMPLETA: next apunta a una ruta de API (authorize) cuyo
      // 302 debe ejecutarlo el navegador, no la navegación RSC.
      window.location.assign(next);
    }
  }, [loading, username]);

  const openModal = (tab: AuthTab) => {
    setModalTab(tab);
    setModalOpen(true);
  };

  const handleAuthed = (name: string) => {
    void refresh();
    // Feedback INMEDIATO: la navegación completa tarda y la landing queda
    // pintada hasta que el navegador confirma la nueva página — sin overlay,
    // el usuario ve una pantalla quieta y no sabe si el clic funcionó.
    setEntrando(true);
    // Seguro: si en 15s el navegador sigue en la landing (algo impidió la
    // navegación), se recupera la pantalla para que pueda reintentar.
    window.setTimeout(() => setEntrando(false), 15000);
    // Un usuario autenticado nunca se queda en "/": a su panel. EXCEPCIÓN: el
    // inicio de sesión federado (OIDC) llega aquí con ?next= a la petición de
    // autorización de otra app del grupo — al entrar, vuelve ahí con una
    // navegación completa (la API responde 302 → /autorizar).
    const next = new URLSearchParams(window.location.search).get('next') ?? '';
    if (isSafeNext(next)) {
      window.location.assign(next);
      return;
    }
    // Navegación COMPLETA en vez de router.replace: tras logear hay que
    // mandar al usuario al panel SÍ o SÍ, aunque el router llegara en un
    // estado raro (hidratación a medias, chunk viejo en caché). Una recarga
    // entera re-evalúa la sesión en el servidor y el proxy remata la regla
    // «con sesión en / → /panel»: imposible quedarse en la landing.
    // eslint-disable-next-line @next/next/no-location-assign-relative-destination -- deliberado: recarga completa como garantía
    window.location.assign('/panel');
  };

  const handleLogout = async () => {
    if (saliendo) return; // un clic basta: mientras sale, el botón está ocupado
    setSaliendo(true);
    const ok = await logout();
    setSaliendo(false);
    if (ok) {
      toast({ title: 'Sesión cerrada', description: 'Hasta pronto.' });
    } else {
      toast({
        title: 'No pudimos cerrar la sesión',
        description: 'Revisa tu conexión e inténtalo otra vez.',
        variant: 'destructive',
      });
    }
  };

  return (
    <div className="flex min-h-screen flex-col">
      {entrando && (
        <div
          role="status"
          aria-live="polite"
          className="fixed inset-0 z-50 flex flex-col items-center justify-center gap-3 bg-background"
        >
          <Loader2 className="size-8 animate-spin text-emerald-600" aria-hidden />
          <p className="text-sm text-muted-foreground">Entrando al panel…</p>
        </div>
      )}
      <Navbar
        username={username}
        loading={loading}
        saliendo={saliendo}
        onLoginClick={() => openModal('login')}
        onLogout={handleLogout}
      />

      <main className="flex flex-1 flex-col">
        <Hero
          username={username}
          onLoginClick={() => openModal('login')}
          onRegisterClick={() => openModal('register')}
        />
      </main>

      <footer className="mt-auto border-t px-4 py-6 text-center text-sm text-muted-foreground">
        <div className="flex flex-wrap items-center justify-center gap-x-5 gap-y-1.5">
          <Link href="/privacidad" className="underline-offset-2 hover:text-foreground hover:underline">
            Privacidad
          </Link>
          <Link href="/legal" className="underline-offset-2 hover:text-foreground hover:underline">
            Términos y aviso legal
          </Link>
          <Link href="/cookies" className="underline-offset-2 hover:text-foreground hover:underline">
            Cookies
          </Link>
          <Link href="/reclamaciones" className="underline-offset-2 hover:text-foreground hover:underline">
            Libro de reclamaciones
          </Link>
          <span>© {new Date().getFullYear()} Atarama Group — Atarama Account</span>
        </div>
      </footer>

      <AuthModal
        open={modalOpen}
        tab={modalTab}
        onOpenChange={setModalOpen}
        onTabChange={setModalTab}
        onSuccess={handleAuthed}
      />
    </div>
  );
}
