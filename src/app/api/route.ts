// Atarama Account — health check para monitoreo (VPS: uptime, balanceador, etc.)
// No filtra detalles internos: solo indica si la app y la base de datos responden.
import { NextRequest, NextResponse } from 'next/server';
import { db } from '@/lib/db';
import { guardApi } from '@/lib/auth/guard';

// Un monitor pinguea cada minuto: 30/min por IP es de sobra.
const LIMIT = 30;
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = guardApi(request, 'health', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  let database = 'up';
  try {
    await db.$queryRaw`SELECT 1`;
  } catch {
    database = 'down';
  }

  return NextResponse.json(
    { ok: database === 'up', database },
    { status: database === 'up' ? 200 : 503 },
  );
}
