// Atarama Account — página pública /recuperar: destino del enlace del correo
// de «¿Olvidaste tu contraseña?». Recibe ?token=… (el crudo, que SOLO viajó
// por el correo) y canjea por una contraseña nueva. Éxito → confirmación y
// vuelta al login; token ausente/inválido → aviso y salida al login para
// pedir otro. Es pública a propósito: quien llega aquí no tiene sesión.
import { ResetPasswordForm } from '@/components/auth/reset-password-form';

export const metadata = {
  title: 'Recuperar contraseña — Atarama Account',
};

export default async function RecuperarPage({
  searchParams,
}: {
  searchParams: Promise<{ token?: string | string[] }>;
}) {
  const { token } = await searchParams;
  const raw = typeof token === 'string' ? token : Array.isArray(token) ? token[0] : '';

  return (
    <main className="flex min-h-svh items-center justify-center bg-muted/30 p-4">
      <div className="w-full max-w-md rounded-xl border bg-card p-6 shadow-sm">
        <h1 className="text-2xl font-bold tracking-tight">Crear una contraseña nueva</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Estás restableciendo la contraseña de tu cuenta de Atarama Account.
        </p>
        <div className="mt-6">
          <ResetPasswordForm token={raw} />
        </div>
      </div>
    </main>
  );
}
