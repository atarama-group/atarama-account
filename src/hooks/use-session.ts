// Atarama Account — estado de sesión del usuario (username y rol autenticados)
'use client';

import { useCallback, useEffect, useState } from 'react';
import { isRole, type Role } from '@/lib/auth/roles';

export function useSession() {
  const [username, setUsername] = useState<string | null>(null);
  const [role, setRole] = useState<Role | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      setUsername(res.ok ? data.username : null);
      setRole(res.ok && isRole(data.role) ? data.role : null);
    } catch {
      setUsername(null);
      setRole(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async (): Promise<boolean> => {
    try {
      const res = await fetch('/api/auth/logout', { method: 'POST' });
      setUsername(null);
      setRole(null);
      return res.ok;
    } catch {
      // La petición ni siquiera salió: la sesión sigue viva en el servidor y
      // el que llama debe avisarlo en vez de fingir que se cerró.
      return false;
    }
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { username, role, loading, refresh, logout };
}
