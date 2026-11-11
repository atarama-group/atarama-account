// GET /api/auth/suggest?length=N — sugiere una contraseña fuerte (la crea el servidor)
import { NextRequest, NextResponse } from 'next/server';
import { generatePassword } from '@/lib/auth/password';
import { guardApi } from '@/lib/auth/guard';

// Generación no sensible: 60 peticiones por IP cada minuto es de sobra.
const LIMIT = 60;
const WINDOW_MS = 60 * 1000;
const MIN = 8;
const MAX = 64;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'suggest', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const requested = Number(request.nextUrl.searchParams.get('length'));
  const length = Number.isInteger(requested) ? Math.min(MAX, Math.max(MIN, requested)) : 16;

  return NextResponse.json({ password: generatePassword(length) });
}
