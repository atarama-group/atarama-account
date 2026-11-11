// Atarama Account — cliente Prisma único (singleton)
import { PrismaClient } from '@prisma/client'
import { requireEnv } from '@/lib/env'

const globalForPrisma = globalThis as unknown as {
  prisma?: PrismaClient
  prismaUrl?: string
}

const datasourceUrl = requireEnv('DATABASE_URL')

// Si .env cambió (p. ej. de Postgres local a Neon), descarta el cliente viejo.
if (globalForPrisma.prisma && globalForPrisma.prismaUrl !== datasourceUrl) {
  globalForPrisma.prisma = undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    datasourceUrl,
    log: ['error'],
  })

globalForPrisma.prisma = db
globalForPrisma.prismaUrl = datasourceUrl
