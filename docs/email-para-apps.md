# Guía de email para las apps de Atarama Group

Atarama Account es el **mailer central del grupo**: las demás apps **no
configuran su propio proveedor** ni guardan API keys de Resend/Brevo/SMTP.
Llaman a un endpoint con su clave y Account envía con el proveedor activo
(Admin · Email). Tu app nunca ve credenciales de terceros y el grupo controla
la reputación de su dominio desde un solo lugar.

> **URL base**: en los ejemplos, `https://account.tudominio.com` es la URL
> desplegada de Atarama Account. Sustitúyela por la real del entorno.

---

## 1. Cómo encaja todo (el flujo completo)

```
Tu app (backend)                Atarama Account                Proveedor activo
     │                                │                              │
     │ 1. POST /api/email/send        │                              │
     │    Authorization: Bearer atma_ │                              │
     │ ─────────────────────────────► │ 2. valida clave + cuerpo     │
     │                                │ ──────────────────────────── │
     │                                │ 3. envía con el proveedor    │
     │                                │    (Resend/Brevo/SMTP)       │
     │ ◄───────────────────────────── │ 4. { ok: true, id: "…" }     │
     │                                │                              │
     │ 5. el correo llega del remitente del GRUPO (no elegible)       │
```

Puntos clave del modelo:

- **Un solo remitente para todo el grupo**: el que configuró el owner. Nadie
  puede suplantar al equipo ni a otra app.
- **Un solo lugar donde rotar credenciales**: si el proveedor cambia, las apps
  no se enteran (ni deben enterarse).
- **Auditoría centralizada**: cada envío real queda en el historial de
  Account con el nombre de la app que lo pidió.

## 2. Tu credencial: la clave `atma_`

Se entrega **UNA sola vez** al registrar tu app en **Admin · Aplicaciones**
(solo owner) — junto al `client_id` y el `client_secret` del login federado
(ver `docs/oidc-para-apps.md`) y a la clave de cobro `atpa_` (ver
`docs/pagos-para-apps.md`). En la BD solo vive su hash SHA-256: un robo de la
base de datos no entrega claves usables.

- Si se pierde, se **rota el secreto de la app** desde el mismo panel (o se
  re-registra): la clave anterior muere al instante.
- **Revocar la app revoca la clave**: el envío deja de funcionar al momento.
- Guardada en el backend, como el `client_secret` — jamás en el frontend, en
  el repo ni en el cliente móvil.

## 3. El endpoint

```
POST https://account.tudominio.com/api/email/send
Authorization: Bearer atma_…
Content-Type: application/json
```

```json
{
  "to": "user@app.com",
  "subject": "Bienvenida a Atarama",
  "text": "Hola — tu cuenta está lista.",
  "html": "<p>Hola — tu cuenta está lista.</p>",
  "replyTo": "soporte@atarama.com"
}
```

| Campo | Obligatorio | Límite |
|---|---|---|
| `to` | sí | un string o array de **máx. 25** correos válidos (254 chars cada uno) |
| `subject` | sí | **≤ 200** chars, no vacío tras recortar; se le limpian saltos de línea |
| `text` | uno de los dos | ≤ 20 000 chars |
| `html` | uno de los dos | ≤ 60 000 chars |
| `replyTo` | no | un correo válido |

**Lo que NO se acepta**:

- `from` — el remitente SIEMPRE es el de la configuración del grupo (nadie
  suplanta al equipo).
- Campos extra — el cuerpo es **estricto**: un campo desconocido devuelve
  `400`. No hay cabeceras adicionales.
- `text`/`html` vacíos o solo espacios — al menos uno debe tener contenido
  real. Si envías los dos, el proveedor hace multipart.

## 4. Respuestas y errores, en detalle

### Éxito (200)

```json
{ "ok": true, "provider": "resend", "id": "re_8f7c…" }
```

`id` es el identificador que dio el proveedor: guárdalo junto al destinatario
si necesitarás rastrear rebotes con el proveedor más tarde.

### Errores

| Status | Cuándo | Qué hacer en tu app |
|---|---|---|
| `400` | JSON roto, campo inválido o desconocido, falta texto | es un bug tuyo: corrige el payload, NO reintentes tal cual |
| `401` | clave ausente, malformada, desconocida o **revocada** | el mensaje es SIEMPRE el mismo (no se filtra el motivo): revisa tu vault; avisa al owner si rotaste |
| `413` | cuerpo > **128 KB** | se comprueba antes de leer nada: reduce la plantilla |
| `429` | límite superado | **espera y reintenta**: respeta `Retry-After` (segundos) |
| `502` | el proveedor rechazó el envío | error transitorio del proveedor, truncado y sin secretos: reintenta con backoff |
| `503` | sin proveedor activo | el owner aún no configuró o activó ninguno: avisa al owner; reintenta más tarde |

El error siempre es JSON `{"error":"…"}` genérico, sin detalles internos.

## 5. Límites (por qué puedes estar seguro de no tumbar nada)

| Límite | Valor |
|---|---|
| Por clave, ráfaga | **20 envíos/min** |
| Por clave, sostenido | **300 envíos/hora** (cuota del proveedor) |
| Por IP, paraguas | 120/min (flood sin clave válida) |
| Tamaño del cuerpo | 128 KB |

Un `429` no es un error: es «espera y reintenta». Diseña tus envíos masivos
para repartirlos: 25 destinatarios por llamada y 20 llamadas por minuto dan
**500 correos/min por app** de sobra para notificaciones transaccionales.

## 6. Ejemplos de integración

### curl

```bash
curl -s https://account.tudominio.com/api/email/send \
  -H "Authorization: Bearer atma_XXXXXXXX" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "ana@ejemplo.com",
    "subject": "Verifica tu correo",
    "html": "<p>Tu código es <b>123456</b></p>",
    "text": "Tu código es 123456"
  }'
```

### Node 18+ / Bun (fetch), con reintentos correctos

```js
const BASE = 'https://account.tudominio.com';
const KEY = process.env.ATARAMA_EMAIL_KEY; // del vault, nunca del repo

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function sendEmail(payload, attempt = 1) {
  const res = await fetch(`${BASE}/api/email/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });

  if (res.status === 429 || res.status === 502 || res.status === 503) {
    // Transitorios: respeta Retry-After y da 3 intentos con backoff.
    if (attempt >= 3) throw new Error(`email ${res.status} tras 3 intentos`);
    const retry = Number(res.headers.get('Retry-After') ?? attempt * 5);
    await sleep(retry * 1000);
    return sendEmail(payload, attempt + 1);
  }

  const data = await res.json();
  if (!res.ok) throw new Error(`email ${res.status}: ${data.error}`);
  return data; // { ok, provider, id }
}
```

### Lote de destinatarios (una llamada, hasta 25)

```js
const recipients = ['a@x.com', 'b@x.com', 'c@x.com'];
await sendEmail({
  to: recipients,               // array: máximo 25 por llamada
  subject: 'Nuevo contenido esta semana',
  html: '<p>Entra a tu panel para verlo.</p>',
  text: 'Entra a tu panel para verlo.',
});
```

### Verificación de correo transaccional (la receta típica)

```js
await sendEmail({
  to: user.email,
  subject: `Tu código: ${code}`,
  text: `Tu código de verificación es ${code}. Caduca en 10 minutos.`,
  html: `<p style="font-size:20px;letter-spacing:4px"><b>${code}</b></p>
         <p style="color:#666">Caduca en 10 minutos. Si no lo pediste tú, ignora este correo.</p>`,
});
```

## 7. Auditoría y ciclo de vida

- Cada envío REAL queda en el historial de actividad como evento de sistema
  `email_send` — con el nombre de la app (clave) que lo pidió, sin cuenta
  detrás. Los rechazos por auth/límites NO se registran (el log no se llena
  de bots).
- Retención: **7 días**, igual que todo el historial.
- El proveedor activo se ve y se cambia en **Admin · Email**; escribir
  credenciales (Resend/Brevo/SMTP) es cosa del **owner**. Las claves de las
  apps se listan ahí en modo lectura.
- Si el envío devuelve `503`, avisa al owner: falta configurar o activar un
  proveedor.

### Preguntas frecuentes

- **¿Puedo elegir el remitente?** No: es el del grupo. Si necesitas que la
  respuesta vaya a otro buzón, usa `replyTo`.
- **¿Hay idempotencia?** El endpoint no lleva clave de idempotencia: si tu
  proceso muere tras el envío y reintentas, el correo puede salir dos veces.
  Deduplica en tu lado (por ejemplo, guarda `usuario+plantilla+fecha` antes de
  llamar) si tus correos son críticos.
- **¿Envíos programados?** No: el endpoint envía al instante. Programa tú la
  llamada (cron de tu app) a la hora que necesites.
- **¿Puedo saber si se abrió o rebotó?** Account no entrega métricas de
  apertura; el `id` del proveedor en la respuesta es tu enlace para consultas
  con el owner.

## 8. Checklist de integración

- [ ] Clave `atma_` guardada en el backend/vault (nunca en el cliente, el repo ni el frontend).
- [ ] Manejo de `429` con `Retry-After` y de `401`/`502`/`503` con reintentos acotados (máx. 3) y mensaje claro al usuario.
- [ ] Cuerpos por debajo de 128 KB y lotes repartidos (≤ 25 destinatarios por llamada).
- [ ] El `from` que muestra tu UI es el del grupo (no puedes elegir otro).
- [ ] Correos transaccionales con plantilla HTML **y** versión `text` para clientes simples.
- [ ] Deduplicación en tu lado si el correo es crítico (no hay clave de idempotencia).
- [ ] El usuario puede pedir reenvío; tu app no reenvía en bucle ante fallos.
- [ ] Prueba en local contra Account de desarrollo antes de producción.
