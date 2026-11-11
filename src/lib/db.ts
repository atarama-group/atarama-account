// Atarama Account — cliente Prisma único (singleton).
// Usa el driver adapter de pg (recomendado por Neon): las consultas van por
// node-postgres dentro de Node, con su DNS resiliente (happy eyeballs), en vez
// del motor Rust de Prisma, que se queda clavado si el resolver del entorno
// devuelve direcciones que no responden primero (le pasaba en el sandbox y
// puede pasar en redes corporativas).
import { PrismaClient } from '@prisma/client'
import { PrismaPg } from '@prisma/adapter-pg'
import { requireEnv } from '@/lib/env'
import { ensureSchema } from '@/lib/db-bootstrap'

const globalForPrisma = globalThis as unknown as {
  client?: ReturnType<typeof makeClient>
  prismaUrl?: string
}

const datasourceUrl = requireEnv('DATABASE_URL')

function makeClient() {
  const base = new PrismaClient({
    adapter: new PrismaPg({ connectionString: datasourceUrl, max: 5 }),
    log: ['error'],
  })

  // Antes de CUALQUIER consulta de modelo: si la tabla "User" no existe en la
  // BD apuntada (otra rama de Neon, BD nueva de Vercel, VPS recién estrenado),
  // se crea sola — así el registro nunca revienta con P2021 (db-bootstrap.ts).
  const db = base.$extends({
    query: {
      $allModels: {
        async $allOperations({ args, query }) {
          await ensureSchema(base);
          return query(args);
        },
      },
    },
  });

  return { base, db };
}

// Si .env cambió (p. ej. de Postgres local a Neon), descarta el cliente viejo.
if (globalForPrisma.client && globalForPrisma.prismaUrl !== datasourceUrl) {
  globalForPrisma.client = undefined
}

const fresh = globalForPrisma.client ?? makeClient()
globalForPrisma.client = fresh
globalForPrisma.prismaUrl = datasourceUrl

export const db = fresh.db
