// Atarama Account — landing + modal de acceso (cliente).
// La ruta "/" (src/app/page.tsx) es un server component force-dynamic que
// monta esto: el nonce de la CSP es distinto en cada petición y solo puede
// inyectarse si el HTML se genera por petición, nunca cacheado.
'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useSession } from '@/hooks/use-session';
import { Navbar } from '@/components/landing/navbar';
import { Hero } from '@/components/landing/hero';
import { AuthModal, AuthTab } from '@/components/auth/auth-modal';
import { useToast } from '@/hooks/use-toast';

export function HomeClient() {
  const router = useRouter();
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<AuthTab>('login');
  const { username, loading, refresh, logout } = useSession();
  const { toast } = useToast();

  const openModal = (tab: AuthTab) => {
    setModalTab(tab);
    setModalOpen(true);
  };

  const handleAuthed = (name: string) => {
    void refresh();
    // Un usuario autenticado nunca se queda en "/": a su cuenta.
    router.replace('/my-account');
  };

  const handleLogout = async () => {
    await logout();
    toast({ title: 'Sesión cerrada', description: 'Hasta pronto.' });
  };

  return (
    <div className="flex min-h-screen flex-col">
      <Navbar
        username={username}
        loading={loading}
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

      <footer className="mt-auto border-t py-6 text-center text-sm text-muted-foreground">
        © 2026 Atarama Group — Atarama Account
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
