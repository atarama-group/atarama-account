// Atarama Account — cliente Prisma único (singleton)
import { PrismaClient } from '@prisma/client'
import { loadEnv } from '@/lib/env'

loadEnv() // garantiza DATABASE_URL de .env aunque el sistema herede otra

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined
}

export const db =
  globalForPrisma.prisma ??
  new PrismaClient({
    log: ['error'],
  })

if (process.env.NODE_ENV !== 'production') globalForPrisma.prisma = db
