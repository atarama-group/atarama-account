// Atarama Account — exportación COMPLETA de los datos de un usuario.
//
// El usuario pide «todo lo que tengo aquí» con un botón (Ley N.º 29733 del
// Perú: derechos de acceso y portabilidad). Esta librea reúne TODAS sus filas
// de TODAS las tablas con datos personales y las devuelve como:
//   · datos.json — legible, con un aviso y las exclusiones de seguridad.
//   · perfil/foto.<ext>  y  comprobantes/ticket-<id>.<ext> — los binarios que
//     viven en bytea, como archivos de verdad dentro del ZIP.
// EXCLUIDO a propósito (y dicho en el propio JSON): passwordHash, secreto 2FA
// cifrado, período TOTP anti-replay y los hashes de códigos de recuperación —
// entregar secretos de autenticación en un archivo descargable convertiría el
// derecho de portabilidad en una filtración esperando a ocurrir.
import { db } from '@/lib/db';

export interface ExportFile {
  name: string;
  bytes: Uint8Array;
}

const EXT: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'application/pdf': 'pdf',
};

const ACTIVITY_CAP = 5000; // el log de una cuenta veterana puede ser enorme
const NOTIFICATIONS_CAP = 2000; // techo de notificaciones de apps en el export
const IMAGES_MAX_BYTES = 40_000_000; // techo blando de binarios por export

export async function buildUserExport(userId: string): Promise<{
  json: Record<string, unknown>;
  files: ExportFile[];
}> {
  const user = await db.user.findUnique({
    where: { id: userId },
    select: {
      id: true,
      username: true,
      email: true,
      role: true,
      twoFactorEnabled: true,
      lastLoginAt: true,
      suspendedAt: true,
      photo: true,
      photoType: true,
      photoUpdatedAt: true,
      emailOptOut: true,
      emailOptOutAt: true,
      termsAcceptedAt: true,
      termsVersion: true,
      createdAt: true,
    },
  });
  if (!user) throw new Error('user-not-found');

  const [sessions, activityTotal, activity, recoveryCodes, creditAccount, transactions, tickets, oidcApps, appNotifications] =
    await Promise.all([
      db.session.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { id: true, userAgent: true, ip: true, createdAt: true, lastSeenAt: true, revokedAt: true },
      }),
      db.activityLog.count({ where: { userId } }),
      db.activityLog.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: ACTIVITY_CAP,
        select: { type: true, detail: true, ip: true, userAgent: true, createdAt: true },
      }),
      db.recoveryCode.findMany({
        where: { userId },
        orderBy: { createdAt: 'asc' },
        select: { createdAt: true, usedAt: true },
      }),
      db.creditAccount.findUnique({
        where: { userId },
        select: { balanceCents: true, updatedAt: true },
      }),
      db.creditTransaction.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          type: true,
          status: true,
          amountCents: true,
          requestedCents: true,
          sourceApp: true,
          appId: true,
          externalReference: true,
          mpPaymentId: true,
          detail: true,
          createdAt: true,
          confirmedAt: true,
        },
      }),
      db.depositTicket.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        select: {
          id: true,
          mimeType: true,
          description: true,
          status: true,
          amountCents: true,
          reviewedBy: true,
          reviewedAt: true,
          createdAt: true,
          updatedAt: true,
          image: true,
        },
      }),
      db.oidcAuthorization.findMany({
        where: { userId },
        orderBy: { firstAuthorizedAt: 'asc' },
        select: { clientId: true, firstAuthorizedAt: true, lastAuthorizedAt: true },
      }),
      // v6.9: los avisos que las apps hermanas dejaron en la cuenta — datos
      // del usuario, así que salen en el export (Ley N.º 29733). Con techo
      // (las 2000 más recientes) para que una cuenta veterana no pueda
      // clavar el endpoint armando un ZIP gigante.
      db.appNotification.findMany({
        where: { userId },
        orderBy: { createdAt: 'desc' },
        take: NOTIFICATIONS_CAP,
        select: {
          appName: true,
          kind: true,
          title: true,
          body: true,
          url: true,
          readAt: true,
          createdAt: true,
        },
      }),
    ]);

  // Soporte: tickets y conversaciones. Los mensajes cuelgan del ticket por
  // ticketId (sin relación en el esquema), así que son dos pasos.
  const supportTickets = await db.supportTicket.findMany({
    where: { userId },
    orderBy: { createdAt: 'asc' },
    select: {
      id: true,
      subject: true,
      category: true,
      status: true,
      createdAt: true,
      updatedAt: true,
      closedAt: true,
      closedBy: true,
    },
  });
  const supportIds = supportTickets.map((t) => t.id);
  const supportMessages = supportIds.length
    ? await db.supportMessage.findMany({
        where: { ticketId: { in: supportIds } },
        orderBy: { createdAt: 'asc' },
        select: {
          id: true,
          ticketId: true,
          senderRole: true,
          body: true,
          fileType: true,
          fileName: true,
          createdAt: true,
          file: true,
        },
      })
    : [];
  const messagesByTicket = new Map<string, typeof supportMessages>();
  for (const m of supportMessages) {
    const list = messagesByTicket.get(m.ticketId) ?? [];
    list.push(m);
    messagesByTicket.set(m.ticketId, list);
  }

  // Binarios → archivos del ZIP; el JSON guarda solo la referencia.
  const files: ExportFile[] = [];
  let imageBytes = 0;
  let imagesDropped = 0;
  const comprobantes: Record<string, unknown>[] = [];
  for (const t of tickets) {
    const { image, ...meta } = t;
    let archivo: string | null = null;
    const ext = EXT[t.mimeType] ?? 'bin';
    if (image && image.byteLength <= IMAGES_MAX_BYTES - imageBytes) {
      imageBytes += image.byteLength;
      archivo = `comprobantes/ticket-${t.id}.${ext}`;
      files.push({ name: archivo, bytes: new Uint8Array(image) });
    } else if (image) {
      imagesDropped += 1;
    }
    comprobantes.push({ ...meta, archivo });
  }

  let foto: string | null = null;
  if (user.photo) {
    const ext = EXT[user.photoType ?? ''] ?? 'bin';
    foto = `perfil/foto.${ext}`;
    files.push({ name: foto, bytes: new Uint8Array(user.photo) });
  }
  const { photo: _p, photoType: _t, photoUpdatedAt: _u, ...cuenta } = user;

  // Conversaciones de soporte: cada ticket con sus mensajes; los adjuntos
  // (foto o PDF del usuario o del staff) salen como archivos soporte/… con el
  // mismo techo blando de tamaño que el resto de binarios.
  const soporte = supportTickets.map((t) => ({
    id: t.id,
    asunto: t.subject,
    estado: t.status,
    creado: t.createdAt,
    ultima_actividad: t.updatedAt,
    cerrado: t.closedAt,
    cerrado_por: t.closedBy,
    mensajes: (messagesByTicket.get(t.id) ?? []).map((m) => {
      const { file, ...meta } = m;
      let adjunto: string | null = null;
      if (file && file.byteLength <= IMAGES_MAX_BYTES - imageBytes) {
        imageBytes += file.byteLength;
        const ext = EXT[m.fileType ?? ''] ?? 'bin';
        adjunto = `soporte/ticket-${t.id}/mensaje-${m.id}.${ext}`;
        files.push({ name: adjunto, bytes: new Uint8Array(file) });
      } else if (file) {
        imagesDropped += 1;
      }
      return {
        ...meta,
        adjunto,
        nombre_del_adjunto: m.fileName,
        tipo_del_adjunto: m.fileType,
      };
    }),
  }));

  const json: Record<string, unknown> = {
    _aviso:
      'Exportación completa de tus datos en Atarama Account (Ley N.º 29733 de Protección de Datos Personales del Perú: derecho de acceso y portabilidad). Los archivos junto a este JSON son tu foto de perfil, tus comprobantes subidos y los adjuntos de tus tickets de soporte (soporte/…).',
    _generado: new Date().toISOString(),
    _excluido_por_seguridad:
      'La contraseña (su hash), el secreto de la verificación en dos pasos y los códigos de recuperación NO se incluyen: entregarlos en un archivo haría que una filtración de este ZIP comprometa tu cuenta. Si necesitas rotarlos, hazlo desde Seguridad.',
    cuenta: { ...cuenta, foto_perfil: foto },
    sesiones: sessions,
    actividad: {
      total: activityTotal,
      incluidas: activity.length,
      nota: activity.length >= ACTIVITY_CAP ? 'Se incluyeron las 5 000 más recientes.' : undefined,
      entradas: activity,
    },
    codigos_de_recuperacion: recoveryCodes,
    creditos: { cuenta: creditAccount ?? { balanceCents: 0 }, movimientos: transactions },
    comprobantes_yape_plin: {
      total: tickets.length,
      fotos_incluidas: tickets.length - imagesDropped,
      ...(imagesDropped > 0
        ? {
            fotos_omitidas: imagesDropped,
            nota: 'Algunas fotos se omitieron por el techo de tamaño del archivo (40 MB); sus metadatos completos están aquí.',
          }
        : {}),
      entradas: comprobantes,
    },
    apps_conectadas: oidcApps,
    notificaciones_de_apps: {
      total: appNotifications.length,
      ...(appNotifications.length >= NOTIFICATIONS_CAP
        ? { nota: `Se incluyeron las ${NOTIFICATIONS_CAP} más recientes.` }
        : {}),
      entradas: appNotifications,
    },
    soporte: {
      total_tickets: soporte.length,
      nota: imagesDropped > 0
        ? 'Algunos adjuntos se omitieron por el techo de tamaño del archivo (40 MB); sus metadatos completos están aquí.'
        : undefined,
      entradas: soporte,
    },
    correos: { opt_out: user.emailOptOut, opt_out_desde: user.emailOptOutAt },
  };
  return { json, files };
}
