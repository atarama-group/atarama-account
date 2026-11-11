// Atarama Account — health check para monitoreo (VPS: uptime, balanceador, etc.)
// No filtra detalles internos: solo indica si la app y la base de datos responden
// y si el esquema (tabla User) está creado. Así un fallo de despliegue tipo P2021
// ("The table public.User does not exist") se ve AQUÍ y no al registrar un usuario.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { guardApi } from '@/lib/auth/guard';

// Un monitor pinguea cada minuto: 30/min por IP es de sobra.
const LIMIT = 30;
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'health', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  let database = 'up';
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }

  // ¿Existe la tabla User? El count() de abajo DISPARA el bootstrap
  // (db-bootstrap.ts): si la tabla faltaba, este ping la crea y el estado
  // informado ya es el real, arreglado. Si sigue "missing", la BD no aceptó DDL.
  let schema = 'unknown';
  if (database === 'up') {
    try {
      await db.user.count(); // bootstrap incluido: repara bases de datos vacías
    } catch {
      /* el estado real lo dice la comprobación de abajo */
    }
    try {
      const rows = await db.$queryRaw<{ presente: number }[]>`
        SELECT COUNT(*)::int AS presente
        FROM information_schema.tables
        WHERE table_schema = 'public' AND table_name = 'User'`;
      schema = rows[0]?.presente ? 'ok' : 'missing'; // missing = la BD no aceptó el bootstrap
    } catch {
      schema = 'unknown';
    }
  }

  return NextResponse.json(
    { ok: database === 'up' && schema === 'ok', database, schema },
    { status: database === 'up' && schema === 'ok' ? 200 : 503 },
  );
}
