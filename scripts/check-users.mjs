// Atarama Account — lista los usuarios de la BD activa (.env) y del Postgres local.
// Uso: node scripts/check-users.mjs
import pg from 'pg';
import { readFileSync } from 'fs';

const env = Object.fromEntries(
  readFileSync('.env', 'utf8')
    .split('\n')
    .map((l) => l.match(/^\s*(\w+)\s*=\s*"?(.*?)"?\s*$/))
    .filter(Boolean)
    .map((m) => [m[1], m[2]]),
);

async function users(label, config) {
  try {
    const c = new pg.Client({ connectionTimeoutMillis: 10000, ...config });
    await c.connect();
    // Prisma crea columnas camelCase: "createdAt".
    const { rows } = await c.query('SELECT username FROM "User" ORDER BY "createdAt"');
    console.log(`${label} -> usuarios: ${rows.map((r) => r.username).join(', ') || '(vacía)'}`);
    await c.end();
  } catch (e) {
    console.log(`${label} -> no disponible (${e.code ?? e.message})`);
  }
}

await users('ACTIVA', { connectionString: env.DATABASE_URL });
await users('LOCAL ', { host: '127.0.0.1', port: 5433, user: 'atarama', password: 'atarama', database: 'atarama' });
