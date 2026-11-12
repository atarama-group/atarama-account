// QA — inyecta N usuarios sintéticos para la tabla del panel Admin.
// No pueden entrar (el hash no es válido) y su createdAt va escalonado hacia
// atrás para que el orden desc sea determinista. Uso:
//   node scripts/qa-insert-users.mjs PREFIJO N
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const [prefix, count] = process.argv.slice(2);
const n = Number(count ?? 10);

if (!prefix) {
  console.error('Uso: node scripts/qa-insert-users.mjs PREFIJO N');
  process.exit(1);
}

const base = Date.now();
for (let i = 1; i <= n; i++) {
  const num = String(i).padStart(3, '0');
  await prisma.user.create({
    data: {
      username: `${prefix}${num}`,
      passwordHash: 'qa-sin-login',
      role: 'user',
      createdAt: new Date(base - i * 1000), // i=1 es el más nuevo de todos
    },
  });
}

console.log(`OK - ${n} usuarios sintéticos creados (${prefix}*)`);
await prisma.$disconnect();
