// Atarama Account — estado de sesión del usuario (qué username está autenticado)
'use client';

import { useCallback, useEffect, useState } from 'react';

export function useSession() {
  const [username, setUsername] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const res = await fetch('/api/auth/me');
      const data = await res.json();
      setUsername(res.ok ? data.username : null);
    } catch {
      setUsername(null);
    } finally {
      setLoading(false);
    }
  }, []);

  const logout = useCallback(async () => {
    await fetch('/api/auth/logout', { method: 'POST' });
    setUsername(null);
  }, []);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  return { username, loading, refresh, logout };
}
