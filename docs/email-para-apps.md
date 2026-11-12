# Guía de email para las apps de Atarama Group

Atarama Account es el **mailer central del grupo**: las demás apps **no
configuran su propio proveedor** ni guardan API keys de Resend/Brevo/SMTP.
Llaman a un endpoint con su clave y Account envía con el proveedor activo
(Admin · Email).

> **URL base**: en los ejemplos, `https://account.tudominio.com` es la URL
> desplegada de Atarama Account. Sustitúyela por la real del entorno.

---

## 1. Tu credencial: la clave `atma_`

Se entrega **UNA sola vez** al registrar tu app en **Admin · Aplicaciones**
(solo owner) — junto al `client_id` y el `client_secret` del login federado
(ver `docs/oidc-para-apps.md`). En la BD solo vive su hash SHA-256.

- Si se pierde, se **rota el secreto de la app** desde el mismo panel (o se
  re-registra): la clave anterior muere al instante.
- **Revocar la app revoca la clave**: el envío deja de funcionar al momento.
- Guardada en el backend, como el `client_secret` — jamás en el frontend.

## 2. El endpoint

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

**Lo que NO se acepta**: `from` (el remitente SIEMPRE es el de la
configuración del grupo — nadie suplanta al equipo), campos extra (el cuerpo
es estricto: un campo desconocido devuelve 400), ni cabeceras adicionales.

Al menos uno de `text`/`html` debe venir con contenido real (no solo
espacios). Si envías los dos, el proveedor hace multipart.

## 3. Respuestas

| Status | Cuándo | Notas |
|---|---|---|
| `200` | enviado | `{ "ok": true, "provider": "resend", "id": "…" }` |
| `400` | JSON o datos inválidos | cuerpo estricto, correos malos, falta texto |
| `401` | clave ausente, malformada, desconocida o **revocada** | SIEMPRE el mismo mensaje: no se filtra el motivo |
| `413` | cuerpo > **128 KB** | se comprueba antes de leer nada |
| `429` | límite superado | con cabecera `Retry-After` (segundos) |
| `502` | el proveedor rechazó el envío | error del proveedor truncado, sin secretos |
| `503` | sin proveedor activo | el owner aún no configuró o no activó ninguno |

## 4. Límites (por qué puedes estar seguro de no tumbar nada)

| Límite | Valor |
|---|---|
| Por clave, ráfaga | **20 envíos/min** |
| Por clave, sostenido | **300 envíos/hora** (cuota del proveedor) |
| Por IP, paraguas | 120/min (flood sin clave válida) |
| Tamaño del cuerpo | 128 KB |

Un 429 no es un error: es «espera y reintenta» — respeta `Retry-After`.

## 5. Ejemplos

**curl**:

```bash
curl -s https://account.tudominio.com/api/email/send \
  -H "Authorization: Bearer atma_XXXXXXXX" \
  -H "Content-Type: application/json" \
  -d '{
    "to": "ana@ejemplo.com",
    "subject": "Verifica tu correo",
    "html": "<p>Tu código es <b>123456</b></p>"
  }'
```

**Node 18+ / Bun (fetch)**:

```js
async function sendEmail(payload) {
  const res = await fetch(`${BASE}/api/email/send`, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${process.env.ATARAMA_EMAIL_KEY}`,
      'Content-Type': 'application/json',
    },
    body: JSON.stringify(payload),
  });
  if (res.status === 429) {
    const retry = Number(res.headers.get('Retry-After') ?? 5);
    await new Promise((r) => setTimeout(r, retry * 1000));
    return sendEmail(payload); // reintenta UNA vez; evita bucles infinitos
  }
  const data = await res.json();
  if (!res.ok) throw new Error(`email ${res.status}: ${data.error}`);
  return data; // { ok, provider, id }
}
```

## 6. Auditoría y ciclo de vida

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

## 7. Checklist de integración

- [ ] Clave `atma_` guardada en el backend/vault (nunca en el cliente).
- [ ] Manejo de 429 con `Retry-After` y de 401/502/503 con mensaje claro al usuario.
- [ ] Cuerpos por debajo de 128 KB y lotes repartidos (≤ 25 destinatarios por llamada).
- [ ] El `from` que muestra tu UI es el del grupo (no puedes elegir otro).
- [ ] Correos transaccionales con plantilla HTML + versión `text` para clientes simples.
