// Debug temporal: reproduce la conexión de db.ts y el bootstrap DDL sobre la
// BD apuntada por DATABASE_URL, para ver el error real sin el health check.
import { PrismaClient } from '@prisma/client';
import { PrismaPg } from '@prisma/adapter-pg';
import { ensureSchema } from '@/lib/db-bootstrap';

const url = process.env.DATABASE_URL ?? '';
console.log('DATABASE_URL:', url.replace(/:\/\/[^@]*@/, '://***@'));

const p = new PrismaClient({
  adapter: new PrismaPg({ connectionString: url, max: 5 }),
});

try {
  await p.$queryRawUnsafe('SELECT 1');
  console.log('SELECT 1: OK');
} catch (e) {
  console.log('SELECT 1 FAIL:', (e as Error).message?.slice(0, 300));
}

try {
  await ensureSchema(p);
  console.log('ensureSchema: OK');
  const r = (await p.$queryRawUnsafe(
    'SELECT COUNT(*)::int AS n FROM "public"."User"',
  )) as { n: number }[];
  console.log('usuarios en BD:', r[0]?.n);
} catch (e) {
  console.log('ensureSchema FAIL:', (e as Error).message?.slice(0, 400));
}

await p.$disconnect();
