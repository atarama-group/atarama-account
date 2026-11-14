// GET /api/credits — el balance y el historial de «Mis créditos» para el
// usuario con sesión. Devuelve el saldo en céntimos (la verdad interna) y en
// soles (para pintar), más las últimas 50 transacciones de TODAS las apps:
// recargas y gastos juntos, con el nombre de la app que gastó.
import { NextRequest, NextResponse } from 'next/server';
import { guardApi, jsonError, clientIp } from '@/lib/auth/guard';
import { getSession } from '@/lib/auth/session';
import { db } from '@/lib/db';
import { fromCents, getBalanceCents, listCreditTransactions } from '@/lib/credits';

const LIMIT = 60;
const WINDOW_MS = 60 * 1000;

export async function GET(request: NextRequest) {
  const blocked = await guardApi(request, 'credits-read', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const session = await getSession();
  if (!session) return jsonError(401, 'Sin sesión activa.');
  const me = await db.user.findUnique({
    where: { id: session.userId },
    select: { id: true, username: true, role: true, suspendedAt: true },
  });
  if (!me || me.suspendedAt) return jsonError(401, 'Sin sesión activa.');

  const [balanceCents, transactions] = await Promise.all([
    getBalanceCents(me.id),
    listCreditTransactions(me.id, 50),
  ]);

  return NextResponse.json(
    {
      balance: fromCents(balanceCents),
      balanceCents,
      currency: 'PEN',
      transactions,
    },
    { headers: { 'Cache-Control': 'no-store' } },
  );
}

// (clientIp queda importado para futuras variantes con log por petición;
//  el GET es de solo lectura y no genera evento de actividad.)
void clientIp;
