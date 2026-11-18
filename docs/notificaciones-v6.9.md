# Notificaciones por correo e ingesta de apps hermanas (v6.9)

Estado del documento: cierre de la v1.0.0. Describe el sistema de
notificaciones implementado en el commit `6ede58e` y los cierres de auditoría
posteriores (abono automático por webhook, clawback, contraseña por staff,
retención y export de datos).

## Principios

1. **Un solo punto de decisión**: `src/lib/notify.ts`. Toda notificación pasa
   por `notify({ userId, kind, ... })`. Nada más habla con el proveedor para
   avisos.
2. **La seguridad no se apaga**: los avisos de seguridad (dispositivo nuevo,
   contraseña, 2FA, suspensión, sesión cerrada por el staff, export de datos)
   salen SIEMPRE por correo a direcciones verificadas, como
   `transactional: true` — ni el opt-out los silencia. No tienen interruptor.
3. **Las demás categorías respetan preferencias**: `User.notifyMoney`,
   `notifySupport` y `notifyApps` (switches en Seguridad). La categoría
   seguridad ni se expone en el API (un POST con `security` devuelve 400).
4. **Solo correos verificados**: `emailVerifiedAt` es requisito. Un correo
   asignado por el staff y nunca confirmado no recibe avisos.
5. **Best-effort**: `notify()` jamás lanza ni agrega latencia (fire-and-forget).
   Sin proveedor configurado calla en silencio; el historial ya quedó escrito
   por la ruta que disparó el aviso.
6. **El filtro de opt-out sigue siendo ÚNICO** (en `send.ts`). `notify()` no
   duplica comprobaciones; solo decide si la categoría merece el envío.

## Catálogo de avisos (NOTIFY_KINDS)

| Categoría | Kind | Disparador |
|---|---|---|
| seguridad | `new_device` | login o 2FA desde una IP sin sesiones previas |
| seguridad | `password_reset_used` | canje del enlace de recuperación |
| seguridad | `password_changed` | cambio de contraseña por el usuario |
| seguridad | `password_changed_by_staff` | el staff fijó la contraseña de otro |
| seguridad | `2fa_enabled` / `2fa_disabled` / `2fa_recovery_regenerated` | Security · 2FA |
| seguridad | `account_suspended` / `account_unsuspended` | Admin · Usuarios |
| seguridad | `session_revoked_remote` | staff cierra una sesión ajena |
| seguridad | `data_exported` | descarga del ZIP de datos |
| dinero | `recharge_confirmed` | webhook MP (producción) o «Verificar ahora» |
| dinero | `recharge_rejected` | MP rechaza el pago |
| dinero | `deposit_accepted` / `deposit_rejected` | revisión de comprobante externo |
| dinero | `credit_refund` | clawback por reembolso/contracargo (solo si aplicó) |
| soporte | `staff_replied` | el soporte responde un ticket |
| soporte | `ticket_closed_by_staff` | el soporte cierra un ticket |
| apps | `app_first_auth` | primer consentimiento a una app hermana |
| apps | `app_notification` | aviso dejado por una app (ingesta) |

La respuesta formal del Libro de Reclamaciones se envía directamente desde
`admin/reclamaciones` con `transactional: true` (el consumidor dejó su correo
para recibir esa respuesta; D.S. 011-2011-PCM) y por eso no está en el
catálogo: no es un aviso condicionado por preferencias, es el deber legal.

## Dedup

En memoria (proceso local), 10 minutos por `(userId, kind)`. Para
`app_notification` la clave incluye el texto: dos avisos distintos son dos
correos. El dedup solo silencia el correo — la fila y el historial se escriben
siempre.

## Ingesta para apps hermanas

`POST /api/apps/notifications` — HTTP Basic con el `client_id` y el
`client_secret` del registro OIDC (el secreto vive como hash SHA-256; la
comparación es timing-safe). Cuerpo estricto (`zod.strictObject`):

```json
{ "username": "o", "title": "≤120", "body": "≤1000",
  "url": "https://… (opcional, ≤300)", "kind": "opcional, ≤40" }
```

- Destinatario por `username` o por `email` (uno solo). La cuenta debe tener
  una fila de `OidcAuthorization` con ESA app: sin autorización o sin usuario
  se responde el mismo **404 neutro** (sin oráculo de cuentas).
- Límites: por IP (guardApi, 120/min) y **por app 60/min** (contador en
  memoria). La app desbocada recibe 429 sin afectar a las demás.
- El aviso se guarda en `AppNotification`, se muestra en
  **Panel → Conectadas → Notificaciones de apps** (con contador de sin leer y
  «marcar todas»), escribe el evento `app_notification` en el historial y — si
  `notifyApps` está activado — sale por correo con botón hacia la `url`.
- Lectura: `GET /api/account/app-notifications` (últimas 50 + `unread`) y
  `POST` para marcar todas.

## Privacidad

- **Export**: el ZIP de datos incluye `notificaciones_de_apps` (Ley N.º
  29733).
- **Retención**: 180 días (`RETAIN_APP_NOTIFICATION_DAYS` en
  `activity.ts`); la purga global `purgeOldActivity()` las limpia igual que
  historial (7 d), auditoría admin (365 d) y sesiones (30 d).

## Esquema y despliegue

- `User`: `notifyMoney`, `notifySupport`, `notifyApps` (BOOLEAN NOT NULL
  DEFAULT true).
- Tabla `AppNotification` + índice `(userId, createdAt)`.
- Ambos se crean idempotentes en `src/lib/db-bootstrap.ts` (DDL plana) — el
  despliegue sobre una BD existente no necesita pasos manuales.

## QA

`scripts/qa-notificaciones.sh` (26.ª suite de la batería): preferencias
(defaults, toggle, validación, historial), autenticación de apps (sin auth,
client_id desconocido, secret malo), validación del cuerpo (un destinatario,
url solo https, títulos >120), 404 neutro, filas vs dedup de correo, feed y
mark-read (incluido el de OTRO usuario), límite por app con 429 y limpieza.
Los correos no son observables en QA a propósito (no hay proveedor): lo
verificado es lo observable (filas, historial, códigos HTTP).
