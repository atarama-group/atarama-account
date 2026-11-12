// QA — inyecta N usuarios sintéticos para la tabla del panel Admin.
// No pueden entrar (el hash no es válido) y su createdAt va escalonado hacia
// atrás para que el orden desc sea determinista. Al más nuevo (i=1) le crea
// UNA sesión activa sintética: así el modal "Sesiones activas" del primer
// toggle de la tabla siempre tiene al menos un botón de cierre que contar.
// Uso:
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
let newest = null;
for (let i = 1; i <= n; i++) {
  const num = String(i).padStart(3, '0');
  const user = await prisma.user.create({
    data: {
      username: `${prefix}${num}`,
      passwordHash: 'qa-sin-login',
      role: 'user',
      createdAt: new Date(base - (i - 1) * 1000), // i=1 es el más nuevo de TODOS (también de las cuentas reales)
    },
  });
  if (i === 1) newest = user; // primera fila de la tabla
}

await prisma.session.create({
  data: {
    id: `qa-sesion-${prefix}-${base}`,
    userId: newest.id, // el más nuevo: primera fila de la tabla
    userAgent: 'QA Bot',
    ip: '10.9.9.9',
  },
});

console.log(`OK - ${n} usuarios sintéticos creados (${prefix}*) + 1 sesión de recuerdo`);
await prisma.$disconnect();
