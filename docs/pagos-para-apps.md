# Guía de pagos para las apps de Atarama Group

Atarama Account es el **cobrador central del grupo**: las demás apps **no
configuran su propio MercadoPago** ni guardan access tokens. Llaman a un
endpoint con su clave y Account crea el enlace de pago **en dólares (USD)**
con el token activo de **Admin · Pagos** (o el del entorno — ver §7). Tu app
solo redirige al usuario a la página de pago y guarda su referencia para
conciliar.

> **URL base**: en los ejemplos, `https://account.tudominio.com` es la URL
> desplegada de Atarama Account. Sustitúyela por la real del entorno.

---

## 1. Cómo encaja todo (el flujo completo)

```
Tu app (backend)              Atarama Account              MercadoPago
     │                              │                            │
     │ 1. POST /api/payments        │                            │
     │    Bearer atpa_ + amount…    │                            │
     │ ──────────────────────────── │ 2. valida clave + importe  │
     │                              │ ────────────────────────── │
     │                              │ 3. crea la preferencia     │
     │                              │    (USD, ATARAMA)          │
     │ ◄─────────────────────────── │ 4. { paymentId, url }      │
     │                              │                            │
     │ 5. redirige al usuario a `url` (checkout alojado de MP)   │
     │                              │                            │
     │ 6. el usuario paga; MP cobra en la cuenta del grupo       │
     │                              │                            │
     │ 7. concilias con paymentId + tu externalReference         │
```

Puntos clave del modelo:

- **Una sola cuenta MP para todo el grupo**: el dinero entra donde el owner lo
  configuró; nadie puede apuntar cobros a otra cuenta.
- **Divisa y descriptor uniformes**: `USD` y `ATARAMA` siempre — la
  conciliación bancaria del grupo no tiene sorpresas.
- **Cada creación queda auditada** en Account con la app que la pidió.

## 2. Tu credencial: la clave `atpa_`

Se entrega **UNA sola vez** al registrar tu app en **Admin · Aplicaciones**
(solo owner) — junto al `client_id`/`client_secret` del login federado y a la
clave de email `atma_` (ver `docs/oidc-para-apps.md` y
`docs/email-para-apps.md`). En la BD solo vive su hash SHA-256: un robo de la
base de datos no entrega claves usables.

- Si se pierde, se **rota el secreto de la app** (el nuevo alta vuelve a
  entregar claves) o se re-registra: la clave anterior muere al instante.
- **Revocar la app revoca la clave**: los cobros dejan de funcionar al momento.
- Guardada en el backend, como el `client_secret` — jamás en el frontend.

> La MISMA clave sirve para gastar créditos del grupo con tu app
> (`docs/creditos-para-apps.md`): es la llave de cobro de tu app en los dos
> circuitos.

## 3. El endpoint

```
POST https://account.tudominio.com/api/payments
Authorization: Bearer atpa_…
Content-Type: application/json
```

```json
{
  "amount": 49.99,
  "description": "Plan Pro anual de TuApp",
  "externalReference": "orden-2026-00123",
  "payerEmail": "cliente@correo.com",
  "backUrls": {
    "success": "https://tuapp.com/pago/ok",
    "failure": "https://tuapp.com/pago/fallo",
    "pending": "https://tuapp.com/pago/pendiente"
  }
}
```

Solo `amount` y `description` son obligatorios; el resto es opcional.

| Campo | Regla |
| --- | --- |
| `amount` | 0.50 – 100 000, máximo 2 decimales (siempre USD) |
| `description` | 1–200 caracteres; aparece como concepto en MercadoPago |
| `externalReference` | ≤ 200; llega a MercadoPago como `app:tu-referencia` para conciliar |
| `payerEmail` | correo válido del pagador (precarga el checkout) |
| `backUrls` | URLs `https` de retorno: `success`, `failure`, `pending` |

El cuerpo es **estricto**: cualquier campo desconocido → `400` (nada de
`currency`, `statement_descriptor` ni campos de MP: los decide el grupo).

## 4. La respuesta

```json
{
  "ok": true,
  "provider": "mercadopago",
  "currency": "USD",
  "amount": 49.99,
  "paymentId": "1234567890",
  "url": "https://www.mercadopago.com/…"
}
```

**Redirige al usuario a `url`** (la página de pago alojada de MercadoPago).
`paymentId` es la id de la preferencia: guárdala **junto a tu
`externalReference`** — es el par que usas para conciliar (§6).

## 5. Errores, en detalle

| Status | Cuándo | Qué hacer en tu app |
|---|---|---|
| `400` | JSON roto o un campo incumple la tabla | bug tuyo: corrige el payload, NO reintentes tal cual |
| `401` | clave ausente, inválida o revocada | siempre el mismo mensaje (no se filtra el motivo): revisa tu vault; avisa al owner si rotó |
| `413` | cuerpo > **64 KB** | reduce el payload |
| `429` | > **20 por minuto** o > **300 por hora** | espera y reintenta: respeta `Retry-After` (segundos) |
| `502` | fallo del proveedor (mensaje truncado, sin secretos) | transitorio: reintenta con backoff |
| `503` | el servicio de pagos aún no tiene token | el owner aún no configuró MP: avísale; reintenta más tarde |

El error siempre es JSON `{"error":"…"}` genérico, sin detalles internos.

### Node 18+ / Bun (fetch), con reintentos correctos

```js
const BASE = 'https://account.tudominio.com';
const KEY = process.env.ATARAMA_PAYMENT_KEY; // del vault, nunca del repo
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function createPayment(order, attempt = 1) {
  const res = await fetch(`${BASE}/api/payments`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      amount: order.usd,                    // 0.50–100000, 2 decimales
      description: order.concept,
      externalReference: order.reference,   // TU id de orden (conciliación)
      payerEmail: order.email,
      backUrls: {
        success: `${process.env.APP_URL}/pago/ok`,
        failure: `${process.env.APP_URL}/pago/fallo`,
        pending: `${process.env.APP_URL}/pago/pendiente`,
      },
    }),
  });

  if (res.status === 429 || res.status === 502 || res.status === 503) {
    if (attempt >= 3) throw new Error(`pagos ${res.status} tras 3 intentos`);
    const retry = Number(res.headers.get('Retry-After') ?? attempt * 5);
    await sleep(retry * 1000);
    return createPayment(order, attempt + 1);
  }

  const data = await res.json();
  if (!res.ok) throw new Error(`pagos ${res.status}: ${data.error}`);
  return data; // { ok, provider, currency, amount, paymentId, url }
}
```

### curl

```bash
curl -s https://account.tudominio.com/api/payments \
  -H "Authorization: Bearer atpa_XXXXXXXX" \
  -H "Content-Type: application/json" \
  -d '{"amount":19.99,"description":"Suscripción mensual","externalReference":"orden-2026-00123"}'
```

## 6. Conciliación: el par (paymentId, externalReference)

1. **Antes de crear el pago**, genera tú una `externalReference` única por
   orden (p. ej. `orden-2026-00123`) y guárdala en tu BD con el importe que
   esperas.
2. **Al recibir la respuesta**, guarda el `paymentId` junto a esa referencia.
3. **Después del pago**, MP puede notificar a la cuenta del grupo (el webhook
   que el owner configure) y TU puedes confirmar el estado con el par guardado:
   la referencia llega a MercadoPago como `app:tu-referencia`, buscable desde
   la API de MP de la cuenta del grupo o desde el panel del owner.
4. **Regla de oro**: no entregues el producto hasta que el estado del pago sea
   `approved` confirmado desde tu lado — ni el `backUrls.success` ni el hecho
   de que el usuario «ya volvió» prueban que el dinero entró.

### Preguntas frecuentes

- **¿Puedo cobrar en otra divisa o con otro descriptor?** No: `USD` y
  `ATARAMA` para todo el grupo.
- **¿Reembolsos?** No existe flujo de reembolso entre apps: la política de
  no-reembolso del grupo vive en `docs/creditos-para-apps.md` y el dinero solo
  se toca desde la cuenta del owner.
- **¿Reintentos con la misma orden?** Crea el pago UNA vez por orden: si el
  fetch muere tras crear la preferencia, reusar la `externalReference` y volver
  a llamar puede dejar dos preferencias para la misma orden — guarda el
  `paymentId` ANTES de redirigir y reutilízalo si ya lo tienes.
- **¿Cuotas del límite mayores?** Habla con el owner: es un límite anti-abuso,
  no una cuota comercial.

## 7. De dónde sale el token (transparencia)

El token activo se toma de **Admin · Pagos** (guardado cifrado en la BD). Si
ahí no hay nada, Account **detecta el entorno**: `MERCADOPAGO_ACCESS_TOKEN`
(también vale `MP_ACCESS_TOKEN` o `MERCADO_PAGO_ACCESS_TOKEN`) en el `.env`
local o en las variables del sistema del despliegue. El panel muestra el
estado «En el entorno (.env)» en ese caso. Lo guardado en la BD **siempre
gana** sobre el entorno.

## 8. Qué se registra

Cada creación real queda en el historial de Atarama Account como
`payment_create` con la clave que la pidió y el importe (evento de sistema:
no aparece en el historial de ninguna cuenta). Los rechazos (401/400/429) no
se registran.

## 9. Checklist de integración

- [ ] Clave `atpa_` guardada en el backend/vault (nunca en el cliente ni el repo).
- [ ] `externalReference` única por orden, generada y guardada ANTES de llamar.
- [ ] `paymentId` guardado junto a la referencia al recibir la respuesta.
- [ ] Redirección al usuario a `url` (checkout alojado de MP), no a un iframe.
- [ ] Entrega del producto solo tras confirmar `approved` desde tu conciliación.
- [ ] Manejo de `429` con `Retry-After` y de `401`/`502`/`503` con reintentos acotados (máx. 3).
- [ ] Importes con exactamente 2 decimales dentro de 0.50–100 000.
- [ ] `backUrls` https reales de tu app (success/failure/pending).
- [ ] Prueba en local contra Account de desarrollo antes de producción.
