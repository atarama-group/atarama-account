// Atarama Account — modal "Editar usuario" (Admin · Usuarios): cambia el
// username, el correo, el ROL, la SUSPENSIÓN y (opcionalmente) la contraseña
// de una cuenta. Las comprobaciones de unicidad las hace el SERVIDOR
// (consulta + índice único); aquí solo se validan las reglas de forma
// compartidas. La contraseña es opcional: la casilla apagada = no se toca.
// El selector de rol solo muestra lo que el actor puede asignar (owner: todos;
// admin: soporte y usuario) y la casilla de suspensión solo aparece si el
// actor puede suspender esa cuenta (los admins no se suspenden entre ellos ni
// a un owner, y nadie toca su propia cuenta): roles.ts decide en cliente Y
// servidor.
'use client';

import { useEffect, useState } from 'react';
import { ChevronRight, Loader2, MonitorSmartphone, Save, UserRoundCog } from 'lucide-react';
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from '@/components/ui/dialog';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { GeneratedPassword } from '@/components/auth/generated-password';
import { ManualPassword } from '@/components/auth/manual-password';
import { RoleBadge } from '@/components/account/role-badge';
import { canAssignRole, canSuspendTarget, ROLES, ROLE_LABELS } from '@/lib/auth/roles';
import { failedRules } from '@/lib/auth/password-strength';
import { useToast } from '@/hooks/use-toast';
import { StepUpField, useActorTwoFa } from '@/components/account/step-up-field';
import type { AdminUser } from './users-view';

interface EditUserModalProps {
  /** Cuenta en edición; null = modal cerrado. */
  user: AdminUser | null;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  /** Quién edita: su id (para ocultar el rol si se edita a sí mismo) y su rol
   *  (para filtrar las opciones del selector). */
  actorId: string;
  actorRole: string | null;
  /** Recarga la tabla tras guardar. */
  onSaved: () => void;
  /** Abre el modal de sesiones de esta cuenta (se pasa solo si el actor puede). */
  onOpenSessions?: (user: AdminUser) => void;
}

type PasswordMode = 'auto' | 'manual';

const MODE_ACTIVE = 'bg-background text-foreground shadow-sm';
const MODE_IDLE = 'text-muted-foreground hover:text-foreground';

export function EditUserModal({
  user,
  open,
  onOpenChange,
  actorId,
  actorRole,
  onSaved,
  onOpenSessions,
}: EditUserModalProps) {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [role, setRole] = useState('');
  const [suspended, setSuspended] = useState(false);
  const [balance, setBalance] = useState(''); // nuevo saldo en soles; '' = no tocar
  const [changePassword, setChangePassword] = useState(false);
  const [password, setPassword] = useState('');
  const [mode, setMode] = useState<PasswordMode>('manual');
  const [submitting, setSubmitting] = useState(false);
  const [code, setCode] = useState(''); // step-up (solo si el ACTOR tiene 2FA)
  const twoFa = useActorTwoFa(open);
  const [fieldError, setFieldError] = useState<{
    username?: string;
    email?: string;
    password?: string;
    role?: string;
    suspended?: string;
    balanceCents?: string;
  } | null>(null);
  const { toast } = useToast();

  // Roles que este actor puede asignar (roles.ts es la única fuente de verdad).
  const roleOptions = ROLES.filter((r) => canAssignRole(actorRole, r));

  // Al abrir, precarga los datos actuales; al cerrar, se olvida todo
  // (igual que el modal de contraseña: nada queda en pantalla).
  useEffect(() => {
    if (open && user) {
      setUsername(user.username);
      setEmail(user.email ?? '');
      setRole(user.role);
      setSuspended(user.suspendedAt !== null);
      setBalance(((user.balanceCents ?? 0) / 100).toFixed(2));
      setChangePassword(false);
      setPassword('');
      setMode('manual');
      setCode('');
      setFieldError(null);
    }
  }, [open, user]);

  // Reglas de forma en vivo (las únicas en cliente: unicidad = servidor).
  const usernameValid = /^[a-z0-9._-]{3,32}$/.test(username);
  const emailTrim = email.trim();
  const emailValid = emailTrim === '' || /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(emailTrim);
  // Saldo: monto absoluto en soles con hasta 2 decimales (negativo = deuda).
  const balanceTrim = balance.trim();
  const balanceValid = balanceTrim === '' || /^-?\d+(\.\d{1,2})?$/.test(balanceTrim);
  const balanceCents = balanceTrim === '' ? null : Math.round((Number(balanceTrim) + Number.EPSILON) * 100);
  const balanceDirty =
    user !== null && balanceCents !== null && balanceCents !== (user.balanceCents ?? 0);
  const pwdFailed = password.length > 0 ? failedRules(password, username) : [];
  const currentlySuspended = user?.suspendedAt != null;
  const dirty =
    user !== null &&
    (username !== user.username ||
      emailTrim !== (user.email ?? '') ||
      role !== user.role ||
      suspended !== currentlySuspended ||
      balanceDirty ||
      (changePassword && password.length > 0));
  const passwordReady = !changePassword || (password.length > 0 && pwdFailed.length === 0);
  // Con 2FA del actor, el código es parte del envío (credenciales/rol/saldo
  // de otra cuenta = acción sensible).
  const codeOk = twoFa !== true || code.trim().length >= 6;
  const canSubmit =
    dirty && usernameValid && emailValid && balanceValid && passwordReady && codeOk && !submitting;

  const switchMode = (nextMode: PasswordMode) => {
    if (nextMode === mode) return;
    setMode(nextMode);
    setPassword(''); // cada modo empieza limpio
  };

  const togglePassword = (checked: boolean) => {
    setChangePassword(checked);
    setPassword('');
    setMode('manual');
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (!user) return;
    setSubmitting(true);
    setFieldError(null);
    try {
      // Solo lo que cambia de verdad: el servidor repite las comprobaciones.
      const payload: Record<string, string | boolean | number> = {};
      if (username !== user.username) payload.username = username;
      if (emailTrim !== (user.email ?? '')) payload.email = emailTrim;
      if (role !== user.role) payload.role = role;
      if (suspended !== currentlySuspended) payload.suspended = suspended;
      // Saldo SOLO si el actor es owner y el monto cambió (el servidor vuelve
      // a exigir el rol: la UI es cortesía, la puerta es del backend).
      if (actorRole === 'owner' && balanceCents !== null && balanceDirty) {
        payload.balanceCents = balanceCents;
      }
      if (changePassword && password.length > 0) payload.password = password;
      // Step-up del actor: con 2FA activa, el PATCH exige el segundo factor.
      if (twoFa === true && code.trim()) payload.code = code.trim();

      const res = await fetch(`/api/admin/users/${user.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });
      const result = await res.json();

      if (!res.ok) {
        if (result.field === 'username') setFieldError({ username: result.error });
        else if (result.field === 'email') setFieldError({ email: result.error });
        else if (result.field === 'password') setFieldError({ password: result.error });
        else if (result.field === 'role') setFieldError({ role: result.error });
        else if (result.field === 'suspended') setFieldError({ suspended: result.error });
        else if (result.field === 'balanceCents') setFieldError({ balanceCents: result.error });
        toast({
          title: 'No se pudo guardar',
          description: result.error,
          variant: 'destructive',
        });
        return;
      }

      onOpenChange(false);
      onSaved();
      const closed = typeof result.closedSessions === 'number' ? result.closedSessions : 0;
      toast({
        title: 'Usuario actualizado',
        description:
          closed > 0
            ? `Guardado. Se cerraron ${closed} ${closed === 1 ? 'sesión' : 'sesiones'} de la cuenta.`
            : 'Los cambios ya están en la tabla.',
      });
    } catch {
      toast({
        title: 'Error de conexión',
        description: 'Inténtalo de nuevo.',
        variant: 'destructive',
      });
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] overflow-y-auto sm:max-w-md">
        <DialogHeader>
          <DialogTitle className="flex items-center gap-2.5">
            <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-indigo-100">
              <UserRoundCog className="size-4.5 text-indigo-700" aria-hidden />
            </span>
            Editar usuario
          </DialogTitle>
          <DialogDescription className="flex flex-wrap items-center gap-1.5">
            Cambios sobre la cuenta
            {user && <strong className="text-foreground">{user.username}</strong>}
            {user && <RoleBadge role={user.role} />}
          </DialogDescription>
        </DialogHeader>

        <form onSubmit={submit} className="space-y-5">
          {/* Username */}
          <div className="space-y-2">
            <Label htmlFor="edit-username">Usuario</Label>
            <Input
              id="edit-username"
              value={username}
              onChange={(e) => setUsername(e.target.value.toLowerCase())}
              maxLength={32}
              autoComplete="off"
              required
            />
            <p className="text-xs text-muted-foreground">
              3-32 caracteres: letras, números, punto, guion y guion bajo. Sin espacios.
            </p>
            {fieldError?.username && (
              <p className="text-xs font-medium text-destructive">{fieldError.username}</p>
            )}
          </div>

          {/* Correo (opcional; vacío = la cuenta se queda sin correo) */}
          <div className="space-y-2">
            <Label htmlFor="edit-email">Correo</Label>
            <Input
              id="edit-email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              type="email"
              maxLength={254}
              placeholder="cuenta@ejemplo.com"
              autoComplete="off"
            />
            <p className="text-xs text-muted-foreground">
              Opcional: no puede repetirse en otra cuenta. Déjalo vacío para quitarlo.
            </p>
            {fieldError?.email && (
              <p className="text-xs font-medium text-destructive">{fieldError.email}</p>
            )}
          </div>

          {/* Rol: solo si la cuenta NO es la del propio actor; opciones
              filtradas por lo que el actor puede asignar (roles.ts) */}
          {user && user.id !== actorId && roleOptions.length > 0 && (
            <div className="space-y-2">
              <p id="edit-role-label" className="text-sm font-medium">
                Rol de la cuenta
              </p>
              <div
                className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
                role="radiogroup"
                aria-labelledby="edit-role-label"
              >
                {roleOptions.map((r) => (
                  <button
                    key={r}
                    type="button"
                    onClick={() => setRole(r)}
                    aria-pressed={role === r}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      role === r ? MODE_ACTIVE : MODE_IDLE
                    }`}
                  >
                    {ROLE_LABELS[r]}
                  </button>
                ))}
              </div>
              <p className="text-xs text-muted-foreground">
                {actorRole === 'owner'
                  ? 'Como owner puedes asignar cualquier rol, incluso owner.'
                  : 'Como admin solo puedes asignar Soporte y Usuario.'}
              </p>
              {fieldError?.role && (
                <p className="text-xs font-medium text-destructive">{fieldError.role}</p>
              )}
            </div>
          )}

          {/* Suspensión: solo si el actor puede suspender ESTA cuenta y no es
              la suya (owner: admins/soporte/usuarios; admin: soporte y
              usuario — los admins no se suspenden entre ellos) */}
          {user && user.id !== actorId && canSuspendTarget(actorRole, user.role) && (
            <div className="space-y-3 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
                <input
                  type="checkbox"
                  checked={suspended}
                  onChange={(e) => setSuspended(e.target.checked)}
                  className="size-4 accent-amber-600"
                />
                Suspender esta cuenta
              </label>
              <p className="text-xs text-muted-foreground">
                {currentlySuspended
                  ? 'Ya está suspendida: desmarca la casilla y guarda para reactivarla.'
                  : 'No podrá iniciar sesión y sus sesiones activas se cierran al instante. Se reactiva desde este mismo modal.'}
              </p>
              {user.suspendedAt && (
                <p className="text-xs font-medium text-destructive">
                  Suspendida desde{' '}
                  {new Date(user.suspendedAt).toLocaleString('es-ES', {
                    day: 'numeric',
                    month: 'short',
                    year: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </p>
              )}
              {fieldError?.suspended && (
                <p className="text-xs font-medium text-destructive">{fieldError.suspended}</p>
              )}
            </div>
          )}

          {/* Saldo de créditos: SOLO para el owner (auditoría v5.1). Los
              demás roles ni lo ven — y aunque un admin lo forje a mano, el
              servidor responde 403: la puerta vive en el backend. */}
          {user && actorRole === 'owner' && (
            <div className="space-y-2 rounded-lg border border-amber-200 bg-amber-50 p-3">
              <div className="flex items-center justify-between gap-2">
                <Label htmlFor="edit-balance">Saldo de créditos (S/)</Label>
                <span className="text-xs font-semibold text-amber-700">
                  Actual: S/ {((user.balanceCents ?? 0) / 100).toFixed(2)}
                </span>
              </div>
              <Input
                id="edit-balance"
                value={balance}
                onChange={(e) => setBalance(e.target.value)}
                inputMode="decimal"
                maxLength={12}
                autoComplete="off"
              />
              <p className="text-xs text-muted-foreground">
                Monto NUEVO absoluto, con hasta 2 decimales (negativo = deuda que bloquea el
                gasto). Cada ajuste queda en el libro de créditos con tu nombre y le avisa a la
                cuenta.
              </p>
              {fieldError?.balanceCents && (
                <p className="text-xs font-medium text-destructive">{fieldError.balanceCents}</p>
              )}
            </div>
          )}

          {/* Contraseña nueva: opcional, con casilla explícita */}
          <div className="space-y-3 rounded-lg border bg-muted/30 p-3">
            <label className="flex cursor-pointer items-center gap-2.5 text-sm font-medium">
              <input
                type="checkbox"
                checked={changePassword}
                onChange={(e) => togglePassword(e.target.checked)}
                className="size-4 accent-indigo-600"
              />
              Cambiar también la contraseña
            </label>

            {changePassword && (
              <div className="space-y-3">
                <div
                  className="grid grid-cols-2 gap-1 rounded-lg bg-muted p-1"
                  role="tablist"
                  aria-label="Modo de la nueva contraseña"
                >
                  <button
                    type="button"
                    onClick={() => switchMode('manual')}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      mode === 'manual' ? MODE_ACTIVE : MODE_IDLE
                    }`}
                  >
                    La escribo yo
                  </button>
                  <button
                    type="button"
                    onClick={() => switchMode('auto')}
                    className={`rounded-md px-3 py-1.5 text-sm font-medium transition-colors ${
                      mode === 'auto' ? MODE_ACTIVE : MODE_IDLE
                    }`}
                  >
                    La genera Atarama
                  </button>
                </div>

                {mode === 'manual' ? (
                  <ManualPassword
                    value={password}
                    onChange={setPassword}
                    username={username}
                    id="edit-new-password"
                    label="Contraseña nueva"
                  />
                ) : (
                  <GeneratedPassword onChange={setPassword} />
                )}
                {fieldError?.password && (
                  <p className="text-xs font-medium text-destructive">{fieldError.password}</p>
                )}
              </div>
            )}
          </div>

          {/* Step-up: tocar credenciales/rol/saldo de otra cuenta con 2FA
              activa vuelve a pedir el segundo factor del staff */}
          {twoFa === true && (
            <StepUpField
              id="stepup-edit-user"
              value={code}
              onChange={setCode}
              context="Para guardar cambios en esta cuenta"
            />
          )}

          <Button type="submit" className="w-full" disabled={!canSubmit}>
            {submitting ? (
              <Loader2 className="size-4 animate-spin" aria-hidden />
            ) : (
              <Save className="size-4" aria-hidden />
            )}
            {submitting ? 'Guardando…' : 'Guardar cambios'}
          </Button>
        </form>

        {/* Sesiones de la cuenta objetivo: modal apilado, sin salir de aquí */}
        {onOpenSessions && (
          <div className="border-t pt-4">
            <button
              type="button"
              onClick={() => user && onOpenSessions(user)}
              className="group flex w-full items-center gap-3 rounded-lg border bg-card p-3 text-left transition-colors hover:bg-accent/40"
            >
              <span className="flex size-9 shrink-0 items-center justify-center rounded-lg bg-sky-100">
                <MonitorSmartphone className="size-4.5 text-sky-700" aria-hidden />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-semibold">Sesiones activas</span>
                <span className="block text-xs text-muted-foreground">
                  Ver los dispositivos de esta cuenta y cerrarlos
                </span>
              </span>
              <ChevronRight
                className="size-4 shrink-0 text-muted-foreground transition-transform group-hover:translate-x-0.5"
                aria-hidden
              />
            </button>
          </div>
        )}
      </DialogContent>
    </Dialog>
  );
}
