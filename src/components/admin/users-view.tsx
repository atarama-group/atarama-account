// Atarama Account — Admin · Usuarios: tabla profesional con todas las cuentas,
// la más nueva primero (createdAt desc) y paginación de 20 en 20. El rol, el
// estado del 2FA, las sesiones vivas y la última conexión vienen del API.
'use client';

import { useCallback, useEffect, useState } from 'react';
import { ChevronLeft, ChevronRight, RefreshCw } from 'lucide-react';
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

interface AdminUser {
  id: string;
  username: string;
  role: string;
  twoFactorEnabled: boolean;
  createdAt: string;
  sessions: number;
  lastSeenAt: string | null;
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

export function AdminUsersView() {
  const [data, setData] = useState<UsersPayload | null>(null);
  const [page, setPage] = useState(1);
  const [error, setError] = useState(false);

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
          Todas las cuentas de Atarama, la más nueva primero, de 20 en 20.
        </p>
      </div>

      <div className="overflow-hidden rounded-xl border bg-card shadow-sm">
        <Table>
          <TableHeader>
            <TableRow className="bg-muted/50 hover:bg-muted/50">
              <TableHead>Usuario</TableHead>
              <TableHead>Rol</TableHead>
              <TableHead>2FA</TableHead>
              <TableHead className="text-right">Sesiones</TableHead>
              <TableHead>Última conexión</TableHead>
              <TableHead>Creada el</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {users === null &&
              !error &&
              [0, 1, 2, 3, 4].map((i) => (
                <TableRow key={i}>
                  <TableCell colSpan={6}>
                    <Skeleton className="h-8 w-full" />
                  </TableCell>
                </TableRow>
              ))}

            {error && users === null && (
              <TableRow>
                <TableCell colSpan={6}>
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
                  colSpan={6}
                  className="p-6 text-center text-sm text-muted-foreground"
                >
                  Todavía no hay cuentas registradas.
                </TableCell>
              </TableRow>
            )}

            {users?.map((user) => (
              <TableRow key={user.id}>
                <TableCell className="font-medium">{user.username}</TableCell>
                <TableCell>
                  <RoleBadge role={user.role} />
                </TableCell>
                <TableCell>
                  {user.twoFactorEnabled ? (
                    <Badge className="bg-emerald-600">Activada</Badge>
                  ) : (
                    <span className="text-muted-foreground">—</span>
                  )}
                </TableCell>
                <TableCell className="text-right tabular-nums">{user.sessions}</TableCell>
                <TableCell className="text-muted-foreground">
                  {user.lastSeenAt ? fecha(user.lastSeenAt) : '—'}
                </TableCell>
                <TableCell className="text-muted-foreground">{dia(user.createdAt)}</TableCell>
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
    </div>
  );
}
