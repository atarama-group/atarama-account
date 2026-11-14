// POST /api/payments/webhook — la notificación de MercadoPago. PÚBLICO: MP no
// puede autenticarse con nuestras claves, así que la seguridad NO depende del
// cuerpo (que podría forjar cualquiera): solo se usa el payment id del aviso
// y el pago se RE-CONSULTA contra la API de MP con el token del proveedor
// activo. Si el pago no corresponde a una recarga de créditos (p. ej. es un
// cobro de una app hermana) se ignora con 200 — MP deja de reintentar.
//   → 200 procesado (haya abono o no)   → 400 cuerpo inservible
//   → 503 sin proveedor activo (MP reintenta más tarde)
import { NextRequest, NextResponse } from 'next/server';
import { z } from 'zod';
import { guardApi, parseBody } from '@/lib/auth/guard';
import { verifyRechargeByPaymentId } from '@/lib/credits';
import { activeProvider } from '@/lib/payments/payments';

const LIMIT = 60;
const WINDOW_MS = 60 * 1000;

const bodySchema = z.strictObject({
  type: z.string().max(40).optional(),
  action: z.string().max(40).optional(),
  data: z.strictObject({ id: z.string().min(1).max(64) }),
});

export async function POST(request: NextRequest) {
  const blocked = await guardApi(request, 'payments-webhook', LIMIT, WINDOW_MS);
  if (blocked) return blocked;

  const body = await parseBody(request, bodySchema);
  if (body instanceof NextResponse) return body;

  const provider = await activeProvider();
  if (!provider || !provider.values.accessToken) {
    // Sin token no se puede verificar nada: 503 para que MP reintente cuando
    // el owner arregle la configuración. La recarga sigue pendiente.
    return NextResponse.json({ received: true }, { status: 503 });
  }

  await verifyRechargeByPaymentId(body.data.id);
  // El resultado interno (abonado, rechazado, ignorado) no se filtra al
  // canal público: MP solo necesita un 2xx para dejar de reintentar.
  return NextResponse.json({ received: true });
}
