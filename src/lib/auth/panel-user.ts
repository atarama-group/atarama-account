// Atarama Account — el usuario del panel con UNA consulta por render.
// El layout (username, role) y la página (/panel: createdAt, email, foto)
// necesitaban cada uno su propio findUnique: en producción con BD remota eso
// eran dos idas y vuelta secuenciales delante del primer render del panel.
// cache() de React deduplica la promesa dentro del mismo pase de render.
import { cache } from 'react';
import { db } from '@/lib/db';

export const getPanelUser = cache((userId: string) =>
  db.user.findUnique({
    where: { id: userId },
    select: {
      username: true,
      role: true,
      createdAt: true,
      email: true,
      photoType: true, // basta para saber si hay foto (sin traer los bytes)
      photoUpdatedAt: true, // versión para invalidar la caché del <img>
    },
  })
);
