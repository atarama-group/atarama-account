# Guía de pagos para las apps de Atarama Group

Atarama Account es el **cobrador central del grupo**: las demás apps **no
configuran su propio MercadoPago** ni guardan access tokens. Llaman a un
endpoint con su clave y Account crea el enlace de pago **en dólares (USD)**
con el token activo de **Admin · Pagos** (o el del entorno — ver §6).

> **URL base**: en los ejemplos, `https://account.tudominio.com` es la URL
> desplegada de Atarama Account. Sustitúyela por la real del entorno.

---

## 1. Tu credencial: la clave `atpa_`

Se entrega **UNA sola vez** al registrar tu app en **Admin · Aplicaciones**
(solo owner) — junto al `client_id`/`client_secret` del login federado y a la
clave de email `atma_` (ver `docs/oidc-para-apps.md` y
`docs/email-para-apps.md`). En la BD solo vive su hash SHA-256.

- Si se pierde, se **rota el secreto de la app** (el nuevo alta vuelve a
  entregar claves) o se re-registra: la clave anterior muere al instante.
- **Revocar la app revoca la clave**: los cobros dejan de funcionar al momento.
- Guardada en el backend, como el `client_secret` — jamás en el frontend.

## 2. El endpoint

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

## 3. La respuesta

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
`paymentId` es la id de la preferencia: con ella y tu `externalReference`
puedes consultar el estado del pago vía tus propias integraciones de
MercadoPago o las notificaciones que MP envía al webhook que configures en tu
cuenta de MP.

Errores: `401` clave ausente/inválida/revocada (idéntico en los tres casos),
`400` cuerpo inválido (el JSON no se parseeó o un campo incumple la tabla),
`413` cuerpo > 64 KB, `429` más de 20 por minuto o 300 por hora (con cabecera
`Retry-After`), `503` el servicio de pagos aún no tiene token, `502` fallo del
proveedor (mensaje truncado, sin secretos).

## 4. Limitaciones a propósito

- **La divisa es siempre USD** y el `statement_descriptor` es `ATARAMA`: la
  conciliación del grupo es uniforme.
- **El token no se elige**: cobras con la cuenta que configuró el owner. Nadie
  puede apuntar cobros a otra cuenta enviando campos extra (el cuerpo es
  estricto: cualquier campo desconocido → `400`).
- 20 creaciones por minuto y por clave: para volúmenes mayores, hablálo con el
  owner (es un límite anti-abuso, no una cuota comercial).

## 5. Qué se registra

Cada creación real queda en el historial de Atarama Account como
`payment_create` con la clave que la pidió y el importe (evento de sistema:
no aparece en el historial de ninguna cuenta). Los rechazos (401/400/429) no
se registran.

## 6. Si el owner pone el token en el entorno

El token activo se toma de **Admin · Pagos** (guardado cifrado en la BD). Si
ahí no hay nada, Account **detecta el entorno**: `MERCADOPAGO_ACCESS_TOKEN`
(también vale `MP_ACCESS_TOKEN` o `MERCADO_PAGO_ACCESS_TOKEN`) en el `.env`
local o en las variables del sistema del despliegue. El panel muestra el
estado «En el entorno (.env)» en ese caso. Lo guardado en la BD **siempre
gana** sobre el entorno.
