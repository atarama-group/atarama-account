# Créditos para apps — la moneda interna del grupo

Los usuarios tienen **créditos en soles** (la cuenta se guarda en **céntimos
enteros**, nunca floats). Recargan en «Mis créditos» del panel con MercadoPago
y se acredita el **neto** que MP deposita tras su comisión. Tú, como app del
grupo, **gastas** esos créditos con la clave de cobro de tu app (`atpa_…`) y
**ves el saldo** en el id_token OIDC o por API.

## 1. Créditos en el login (OIDC)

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
saldo al segundo, pregunta por API (sección 3).

## 2. Gastar créditos

```
POST /api/credits/spend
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
| `402` | Créditos insuficientes (el saldo no se tocó) |
| `403` | Usuario suspendido |
| `409` | `external_reference` ya usada por otra operación |
| `400` | Cuerpo inválido (importe sucio, descripción vacía, campos extra) |
| `401` | Clave de cobro inválida o revocada |
| `429` | Límite: 60/min y 600/h por clave |

**Idempotencia**: si tu app reintenta con la MISMA `externalReference`, la
respuesta es el resultado original con `"already":true` — nunca se cobra dos
veces. El débito es atómico: dos compras en paralelo no pueden gastar el mismo
saldo por debajo de cero.

**El gasto queda en el historial del usuario** con el nombre de tu app, así
que usa `description` que él reconozca ("100 monedas", "Suscripción mensual").

## 3. Consultar el saldo vigente

```
GET /api/credits/balance?userId=<sub>
Authorization: Bearer atpa_…
→ {"balance":4.35,"balanceCents":435,"currency":"PEN"}
```

Útil antes de ofrecer una compra (si no alcanza, ni la ofrezcas) y tras
gastar (la respuesta del spend ya trae el saldo nuevo).

## 4. Qué NO hay (a propósito)

- **La clave de email (`atma_`) no sirve aquí** ni la de cobro sirve para el
  email: espacios de claves separados.
- **Ninguna app puede RECARGAR créditos**: la recarga es exclusivamente del
  usuario contra MercadoPago (evita que una app "imprima" moneda).
- El endpoint de gasto no acepta créditos negativos ni "reservas": si necesitas
  pre-autorizar, consulta el saldo y gasta en el momento de la entrega.

## 5. Errores y reintentos

Los errores son JSON `{"error":"…"}` genéricos (sin detalles internos). Ante
`429`, respeta el header `Retry-After`. Ante `402`, muestra al usuario el
camino de recarga (el botón de su panel). Reintenta `5xx` con backoff y la
MISMA `externalReference`: el sistema lo convierte en idempotente.
