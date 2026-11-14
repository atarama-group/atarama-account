# Créditos para apps — la moneda interna del grupo

Los usuarios tienen **créditos en soles** (la cuenta se guarda en **céntimos
enteros**, nunca floats). Recargan en «Mis créditos» del panel con MercadoPago
y se acredita el **neto** que MP deposita tras su comisión. Tú, como app del
grupo, **gastas** esos créditos con la clave de cobro de tu app (`atpa_…`) y
**ves el saldo** en el id_token OIDC o por API.

> **URL base**: en los ejemplos, `https://account.tudominio.com` es la URL
> desplegada de Atarama Account. Sustitúyela por la real del entorno.

---

## 1. Cómo encaja todo (el flujo completo)

```
Usuario                    Tu app (backend)              Atarama Account
  │                              │                              │
  │ 1. entra con «Entrar con     │                              │
  │    Atarama» (OIDC)           │                              │
  │ ──────────────────────────── │ ──────────────────────────── │
  │ 2. recibes sub + credits     │  (id_token / userinfo)       │
  │                              │                              │
  │ 3. «comprar 100 monedas»     │                              │
  │ ──────────────────────────── │ 4. POST /api/credits/spend   │
  │                              │    Bearer atpa_ + userId     │
  │                              │    + amount + externalRef    │
  │                              │ ──────────────────────────── │
  │                              │ ◄──── balanceCents nuevo ─── │
  │ 5. entregas las monedas      │                              │
```

Reglas del modelo:

- La recarga **solo la hace el usuario** contra MercadoPago en su panel: tu
  app (ni ninguna otra) puede imprimir moneda.
- El débito de créditos es **atómico en la base de datos**: dos compras en
  paralelo no pueden gastar el mismo saldo por debajo de cero.
- Todo queda en un **libro** visible para el usuario (recargas, gastos,
  reversiones) — tu `description` es lo que él ve, así que escríbela pensando
  en él.

## 2. Créditos en el login (OIDC)

El `id_token` y el `userinfo` traen los créditos junto al resto de la identidad:

```json
{
  "sub": "clh…",
  "name": "carlos",
  "role": "user",
  "credits": 9.85,
  "credits_cents": 985,
  "updated_at": 1731500000
}
```

`credits` es para mostrar; `credits_cents` es para **aritmética** (enteros,
sin sorpresas de coma flotante). Es una foto del momento del login: para el
saldo al segundo, pregunta por API (sección 4).

**Trata `credits < 0` como cuenta bloqueada** (política de no-reembolso, §5):
es la señal de que el dinero de una recarga volvió y sus créditos fueron
revertidos. No intentes compensarlo por tu lado; el usuario sale del bloqueo
recargando.

## 3. La clave que usa tu app

La misma clave de cobro `atpa_…` que usas para crear enlaces de pago
(`docs/pagos-para-apps.md`): se entrega UNA sola vez al registrar la app en
Admin · Aplicaciones, en la BD solo vive su hash SHA-256 y **revocar la app la
mata al instante**. Espacios de claves separados: la clave de email `atma_`
no sirve aquí, ni la de cobro sirve para el email.

## 4. Consultar el saldo vigente

```
GET https://account.tudominio.com/api/credits/balance?userId=<sub>
Authorization: Bearer atpa_…
→ {"balance":4.35,"balanceCents":435,"currency":"PEN"}
```

- `401` clave inválida · `400` sin `userId` · `404` usuario inexistente ·
  `429` mismo límite que el gasto.
- Útil antes de ofrecer una compra (si no alcanza, ni la ofrezcas) y tras
  gastar (la respuesta del spend ya trae el saldo nuevo).

```bash
curl -s "https://account.tudominio.com/api/credits/balance?userId=clh…" \
  -H "Authorization: Bearer atpa_XXXXXXXX"
```

## 5. Gastar créditos

```
POST https://account.tudominio.com/api/credits/spend
Authorization: Bearer atpa_…        ← tu clave de cobro
Content-Type: application/json

{
  "userId": "<sub que te dio el login>",
  "amount": 5.5,                     ← soles, máx. 2 decimales, ≤ 5000
  "description": "Compra de 100 monedas",
  "externalReference": "order-123"   ← RECOMENDADO: tu id de operación
}
```

Respuestas:

| Código | Significado |
| --- | --- |
| `200` | `{"ok":true,"balance":4.35,"balanceCents":435,"debited":5.5,"transactionId":"…","already":false}` |
| `402` | Créditos insuficientes (o saldo negativo tras una reversión): el saldo no se tocó |
| `403` | Usuario suspendido |
| `409` | `external_reference` ya usada por otra operación |
| `400` | Cuerpo inválido (importe sucio, descripción vacía, campos extra) |
| `401` | Clave de cobro inválida o revocada |
| `429` | Límite: 60/min y 600/h por clave (con `Retry-After`) |

**Idempotencia**: si tu app reintenta con la MISMA `externalReference`, la
respuesta es el resultado original con `"already":true` — nunca se cobra dos
veces. En una carrera (la misma referencia dos veces a la vez), el perdedor
responde `already:true` con el resultado del ganador: tu app puede tratar
cualquier `200` de la referencia como «cobrado una vez».

**El gasto queda en el historial del usuario** con el nombre de tu app, así
que usa `description` que él reconozca ("100 monedas", "Suscripción mensual").

### Node 18+ / Bun (fetch), patrón completo

```js
const BASE = 'https://account.tudominio.com';
const KEY = process.env.ATARAMA_PAYMENT_KEY;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// Cobra SIEMPRE con una externalReference única y guardada ANTES de llamar.
async function spendCredits(userId, soles, description, externalReference, attempt = 1) {
  const res = await fetch(`${BASE}/api/credits/spend`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({ userId, amount: soles, description, externalReference }),
  });

  if (res.status === 429 || res.status >= 500) {
    if (attempt >= 3) throw new Error(`spend ${res.status} tras 3 intentos`);
    const retry = Number(res.headers.get('Retry-After') ?? attempt * 5);
    await sleep(retry * 1000);
    return spendCredits(userId, soles, description, externalReference, attempt + 1);
  }

  const data = await res.json();
  if (res.status === 402) {
    // Sin fondos (o cuenta bloqueada por reversión): NO reintentes.
    return { ok: false, reason: 'insufficient', balance: data.error };
  }
  if (!res.ok) throw new Error(`spend ${res.status}: ${data.error}`);
  return { ok: true, ...data }; // { ok, balance, balanceCents, debited, transactionId, already }
}
```

**Regla de oro**: entrega el producto solo con `ok:true` y — si tu operación
es cara — revalida el saldo con GET antes de comprometerte.

## 6. Qué NO hay (a propósito)

- **La clave de email (`atma_`) no sirve aquí** ni la de cobro sirve para el
  email: espacios de claves separados.
- **Ninguna app puede RECARGAR créditos**: la recarga es exclusivamente del
  usuario contra MercadoPago (evita que una app "imprima" moneda).
- El endpoint de gasto no acepta créditos negativos ni "reservas": si necesitas
  pre-autorizar, consulta el saldo y gasta en el momento de la entrega.
- **NO EXISTE el reembolso** (política de no-reembolso, auditoría v5): no hay
  endpoint ni flujo que devuelva dinero ni re-credite nada. Si el DINERO de una
  recarga vuelve por su propio camino (disputa del comprador, contracargo del
  banco o devolución desde el panel de MercadoPago), el sistema lo detecta vía
  la re-consulta al webhook y **revierte automáticamente los créditos** que esa
  recarga acreditó — siempre por el neto completo, en la misma transacción del
  libro, una sola vez aunque MP avise repetidas veces.
- **El saldo puede ser NEGATIVO** después de una reversión, y un saldo
  negativo bloquea todo gasto (el `402` responde hasta que el usuario recargue
  y vuelva a saldo positivo). Tus apps deben tratar un `credits < 0` en los
  claims OIDC o un `balanceCents < 0` en la API de saldo como «cuenta
  bloqueada por reversión»: no lo intentes compensar por tu lado.
- El **owner** puede ajustar el saldo de una cuenta desde el panel
  (Admin · Usuarios, auditoría v5.1): cada ajuste deja fila `adjust` en el
  libro con su nombre. No hay endpoint de ajuste para apps — si crees que una
  cuenta necesita corrección a mano, pídeselo al owner.

## 7. Errores y reintentos

Los errores son JSON `{"error":"…"}` genéricos (sin detalles internos). Ante
`429`, respeta el header `Retry-After`. Ante `402`, muestra al usuario el
camino de recarga (el botón de su panel). Reintenta `5xx` con backoff y la
MISMA `externalReference`: el sistema lo convierte en idempotente.

## 8. Checklist de integración

- [ ] Clave `atpa_` guardada en el backend/vault (nunca en el cliente ni el repo).
- [ ] `externalReference` única por operación, guardada ANTES de llamar (tu id de pedido).
- [ ] Tratamiento de `already:true` como «cobrado una vez» (reintentos seguros).
- [ ] `402` interpretado como «sin saldo / cuenta bloqueada»: camino de recarga al usuario, sin reintentos.
- [ ] `credits_cents` (no `credits`) para toda la aritmética en tu app.
- [ ] `credits < 0` / `balanceCents < 0` tratados como cuenta bloqueada por reversión.
- [ ] Descripciones que el usuario reconozca (aparecen en su historial con el nombre de tu app).
- [ ] `429` con `Retry-After` y `5xx` con backoff acotado (máx. 3 intentos).
- [ ] Saldo revalidado por GET antes de operaciones caras.
- [ ] Prueba en local contra Account de desarrollo antes de producción.
