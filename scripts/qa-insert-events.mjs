#!/usr/bin/env node
// QA — inserta N eventos sintéticos de actividad para un usuario (paginación).
import { PrismaClient } from '@prisma/client';

const db = new PrismaClient();
const username = process.argv[2];
const n = Number(process.argv[3] ?? 14);

if (!username) {
  console.error('uso: node qa-insert-events.mjs USERNAME [N]');
  process.exit(1);
}

const user = await db.user.findUnique({ where: { username } });
if (!user) {
  console.error(`no existe el usuario ${username}`);
  process.exit(1);
}

const types = ['login', 'logout', 'password_changed', '2fa_enabled', 'session_revoked'];
await db.activityLog.createMany({
  data: Array.from({ length: n }, (_, i) => ({
    userId: user.id,
    type: types[i % types.length],
    detail: `evento QA ${i + 1} de prueba de paginación`,
    ip: `10.0.0.${(i % 250) + 1}`,
    userAgent: 'qa-historial',
  })),
});
console.log(`insertados ${n} eventos para ${username}`);
await db.$disconnect();
