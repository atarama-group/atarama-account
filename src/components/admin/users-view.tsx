// Atarama Account — Admin · Usuarios: tabla profesional con todas las cuentas,
// la más nueva primero (createdAt desc) y paginación de 20 en 20. La tabla
// muestra lo esencial: usuario (con su rol y el badge "Suspendida" si lo está),
// última conexión y creación. Todo lo demás (username, correo, contraseña,
// rol, suspensión y sesiones) se edita en el modal que abre el botón "Editar"
// de cada fila; solo aparece si canEdit (owner/admin: un admin jamás edita a
// un owner, y el soporte ve la tabla sin botones). Los límites de quién puede
// asignar roles o suspender los decide roles.ts en cliente Y servidor.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, Pencil, RefreshCw } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Skeleton } from '@/components/ui/skeleton';
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@/components/ui/table';
import { RoleBadge } from '@/components/account/role-badge';
import { EditUserModal } from './edit-user-modal';
import { UserSessionsModal } from './user-sessions-modal';

export interface AdminUser {
  id: string;
  username: string;
  role: string;
  email: string | null;
  lastLoginAt: string | null;
  createdAt: string;
  suspendedAt: string | null;
  /** Saldo de créditos de la cuenta en céntimos (0 si nunca recargó). */
  balanceCents: number;
  canEdit: boolean;
}

interface UsersPayload {
  total: number;
  page: number;
  pages: number;
  users: AdminUser[];
}

const PAGE_SIZE = 20;

const fecha = (iso: string) =>
  new Date(iso).toLocaleString('es-ES', {
    day: 'numeric',
    month: 'short',
    hour: '2-digit',
    minute: '2-digit',
  });

const dia = (iso: string) =>
  new Date(iso).toLocaleDateString('es-ES', {
    day: 'numeric',
    month: 'short',
    year: 'numeric',
  });

interface AdminUsersViewProps {
  /** Quién mira la tabla: su id y rol filtran edición y roles asignables. */
  actorId: string;
  actorRole: string | null;
}

export function AdminUsersView({ actorId, actorRole }: AdminUsersViewProps) {
  const [data, setData] = useState<UsersPayload | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);
  const [editing, setEditing] = useState<AdminUser | null>(null);
  const [sessionsFor, setSessionsFor] = useState<AdminUser | null>(null);

  const load = useCallback(async (target: number) => {
    setError(false);
    try {
      const res = await fetch(`/api/admin/users?page=${target}&pageSize=${PAGE_SIZE}`);
      if (!res.ok) throw new Error();
      const payload: UsersPayload = await res.json();
      // Si la página pedida se quedó vacía (p. ej. tras borrar cuentas),
      // retrocedemos una hasta encontrar contenido.
      if (payload.users.length === 0 && payload.page > 1) {
        void load(payload.page - 1);
        return;
      }
      setData(payload);
      setPage(payload.page);
    } catch {
      setError(true);
    }
  }, []);

  useEffect(() => {
    void load(1);
  }, [load]);

  const users = data?.users ?? null;
  const pages = data?.pages ?? 1;
  const total = data?.total ?? 0;

  return (
    <div className="space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Usuarios</h1>
        <p className="text-sm text-muted-foreground">
          Todas las cuentas de Atarama, la más nueva primero, de 20 en 20. Pulsa Editar para
          cambiar usuario, correo, contraseña, rol, suspensión o sesiones.
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead>Usuario</TableHead>
              <TableHead>Última conexión</TableHead>
              <TableHead>Creación</TableHead>
              <TableHead className="text-right">
                <span className="sr-only">Acciones</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users === null &&
              !error &&
              [0, 1, 2, 3, 4].map((i) => (
                <TableRow key={i}>
                  <TableCell colSpan={4}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))}

            {error && users === null && (
              <TableRow>
                <TableCell colSpan={4}>
                  <div className="flex items-center justify-between p-4 text-sm text-muted-foreground">
                    No se pudo cargar el listado.
                    <Button variant="outline" size="sm" onClick={() => void load(page)}>
                      <RefreshCw className="size-4" aria-hidden />
                      Reintentar
                    </Button>
                  </div>
                </TableCell>
              </TableRow>
            )}

            {users !== null && users.length === 0 && (
              <TableRow>
                <TableCell
                  colSpan={4}
                  className="p-6 text-center text-sm text-muted-foreground"
                >
                  Todavía no hay cuentas registradas.
                </TableCell>
              </TableRow>
            )}

            {users?.map((user) => (
              <TableRow key={user.id}>
                <TableCell>
                  <span className="flex flex-wrap items-center gap-1.5">
                    <span className="font-medium">{user.username}</span>
                    <RoleBadge role={user.role} />
                    {user.suspendedAt && (
                      <Badge variant="outline" className="border-red-300 bg-red-100 text-red-800">
                        Suspendida
                      </Badge>
                    )}
                  </span>
                </TableCell>
                <TableCell className="text-muted-foreground">
                  {user.lastLoginAt ? fecha(user.lastLoginAt) : '—'}
                </TableCell>
                <TableCell className="text-muted-foreground">{dia(user.createdAt)}</TableCell>
                <TableCell className="text-right">
                  {user.canEdit && (
                    <Button variant="outline" size="sm" onClick={() => setEditing(user)}>
                      <Pencil className="size-4" aria-hidden />
                      Editar
                    </Button>
                  )}
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>

        {/* Paginación: siempre visible, con el total de cuentas a la vista */}
        <div className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3">
          <p className="text-sm text-muted-foreground">
            {data ? `Página ${page} de ${pages} · ${total} cuentas` : 'Cargando…'}
          </p>
          <div className="flex gap-2">
            <Button
              variant="outline"
              size="sm"
              disabled={page <= 1 || data === null}
              onClick={() => void load(page - 1)}
            >
              <ChevronLeft className="size-4" aria-hidden />
              Anterior
            </Button>
            <Button
              variant="outline"
              size="sm"
              disabled={page >= pages || data === null}
              onClick={() => void load(page + 1)}
            >
              Siguiente
              <ChevronRight className="size-4" aria-hidden />
            </Button>
          </div>
        </div>
      </div>

      <EditUserModal
        user={editing}
        open={editing !== null}
        actorId={actorId}
        actorRole={actorRole}
        onOpenChange={(open) => {
          if (!open) setEditing(null);
        }}
        onSaved={() => void load(page)}
        onOpenSessions={(user) => setSessionsFor(user)}
      />
      <UserSessionsModal
        user={sessionsFor}
        open={sessionsFor !== null}
        onOpenChange={(open) => {
          if (!open) setSessionsFor(null);
        }}
      />
    </div>
  );
}
