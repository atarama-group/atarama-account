// GET /api/health — sondeo de vida para monitores de uptime y balanceadores
// (auditoría profunda pre-cierre 1.0.0). Barato y sin auth: si el proceso
// responde y la BD contesta un ping, la app está viva de verdad. Cualquier
// fallo de BD responde 503 para que el monitor lo trate como caída y no como
// un 200 engañoso.
import { NextResponse } from 'next/server';
import { db } from '@/lib/db';

export async function GET() {
  try {
    await db.$queryRaw`SELECT 1`;
    return NextResponse.json(
      { ok: true, db: 'up', ts: new Date().toISOString() },
      { headers: { 'Cache-Control': 'no-store' } },
    );
  } catch {
    return NextResponse.json(
      { ok: false, db: 'down' },
      { status: 503, headers: { 'Cache-Control': 'no-store' } },
    );
  }
}
