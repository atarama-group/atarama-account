// POST /api/auth/logout — cierra la sesión
import { NextResponse } from 'next/server';
import { destroySession } from '@/lib/auth/session';

export async function POST() {
  await destroySession();
  return NextResponse.json({ ok: true });
}
