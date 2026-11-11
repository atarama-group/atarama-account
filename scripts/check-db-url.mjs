#!/usr/bin/env node
// Atarama Account — diagnostico de una DATABASE_URL: conecta, comprueba la tabla
// User y lista usuarios. Uso:
//   node scripts/check-db-url.mjs "postgresql://usuario:clave@host/db?opciones"
import { PrismaClient } from '@prisma/client';

const url = process.argv[2];
if (!url) {
  console.error('Uso: node scripts/check-db-url.mjs "<DATABASE_URL>"');
  process.exit(1);
}

// No imprimimos la cadena completa (lleva la clave); solo host y parámetros.
const safeUrl = url.replace(/\/\/([^:]+):[^@]+@/, '//$1:***@');
console.log('Probando:', safeUrl);

const db = new PrismaClient({ datasourceUrl: url });
try {
  await db.$queryRaw`SELECT 1`;
  console.log('  SELECT 1            : OK (conecta)');
  const rows = await db.$queryRaw`
    SELECT COUNT(*)::int AS presente FROM information_schema.tables
    WHERE table_schema = 'public' AND table_name = 'User'`;
  const presente = rows[0]?.presente ?? 0;
  console.log(`  tabla public."User" : ${presente ? 'EXISTE' : 'NO EXISTE (falta db:push)'}`);
  if (presente) {
    const users = await db.user.findMany({
      select: { username: true, role: true },
      orderBy: { createdAt: 'asc' },
      take: 10,
    });
    console.log(`  usuarios (${users.length}):`, users.map((u) => `${u.username}(${u.role})`).join(', ') || '(ninguno)');
  }
} catch (error) {
  console.log(`  ERROR: ${error.code ?? ''}`);
  console.log(String(error.message).slice(0, 500));
  if (error.meta) console.log('  meta:', JSON.stringify(error.meta).slice(0, 300));
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
