# Atarama Account

Cuenta única para todo **Atarama Group**. Landing "Hola Mundo" con acceso por modal: registro solo con username (la contraseña la crea el sistema), login, y todos los endpoints blindados.

## Stack

- **Next.js 16** (App Router) + TypeScript + Tailwind + shadcn/ui
- **PostgreSQL** (local: Postgres embebido, sin root — producción: cualquier Postgres gestionado)
- **Prisma** ORM · solo **2 variables de entorno**

## Variables de entorno (`.env`)

```bash
DATABASE_URL="postgresql://usuario:contrasena@localhost:5433/atarama"
AUTH_SECRET="un-secreto-largo-y-aleatorio"   # openssl rand -hex 32
```

## Arranque en local

```bash
bun install
bun run db:push      # crea/actualiza tablas en la BD de DATABASE_URL
bun run dev          # http://localhost:3000
```

**Base de datos, dos modos según `DATABASE_URL` en `.env`:**
- Apuntando a **localhost** → `bun run db:start` levanta el Postgres embebido (el `predev` lo hace solo).
- Apuntando a **Neon** (u otro Postgres remoto) → se usa directamente; el `predev` detecta `@localhost` y no arranca nada local.

> Nota Neon + Prisma: usa la cadena **pooler** (`-pooler`) con `sslmode=require`.
> El parámetro `channel_binding=require` que Neon añade hoy por defecto es
> inofensivo: Prisma lo ignora (verificado con la app completa). No pasa nada por
> dejarlo tal cual llega del dashboard de Neon.

## Roles

Cuatro roles de momento: **owner** (dueño), **admin**, **support** y **user**.
Viven en la columna `role` de `User`, validados en `src/lib/auth/roles.ts`:
añadir uno nuevo es una línea en `ROLES`, sin migraciones.

- **owner**: la cuenta `owner`. Quien registre ese username nace owner.
- **admin**: personas de confianza — gestión de usuarios desde el panel.
- **support**: primera línea — atiende a los usuarios y escala a los admins.
- **user**: cualquier otra cuenta.

> ⚠️ **Reclama `owner` cuanto antes**: hasta que alguien lo registre, cualquiera
> puede hacerlo y quedarse el rol owner. Créalo tú nada más desplegar:
>
> ```bash
> DATABASE_URL="<cadena de producción>" bun run owner:seed   # o: node scripts/seed-owner.mjs
> ```
>
> Genera la cuenta con una contraseña fuerte que se muestra UNA sola vez.
> Si ya existe con otro rol, lo repara a owner; con `--reset` genera otra contraseña.

Los permisos viven en `roles.ts` y se aplican en las rutas y en la UI del panel:
**owner** edita cuentas y asigna cualquier rol; **admin** edita cuentas y asigna
solo `support` y `user` (jamás `admin` ni `owner`, y jamás toca a un owner);
nadie cambia su propio rol. Cambiar el rol cierra las sesiones de la cuenta
editada y deja evento `role_changed` en su historial.

**Suspensión**: desde el mismo modal, el staff puede suspender una cuenta
(`suspendedAt` en la BD) — no podrá iniciar sesión (el login y el segundo paso
de la 2FA lo rechazan), sus sesiones mueren al instante (`getSession` también
comprueba el estado) y el badge "Suspendida" se ve en la tabla. Puede
reactivarse desde el mismo modal. Límites: owner suspende admins/soporte/
usuarios pero jamás a un owner; un admin solo suspende soporte y usuario —
los admins no se suspenden entre ellos; nadie suspende su propia cuenta.

## Contraseñas

Al registrarse, cada uno elige: **generada por el sistema** (por defecto, slider
de 8-64 caracteres) o **escrita por el usuario**, con medidor de fuerza y
checklist en vivo. En ambos casos valen las mismas reglas, compartidas por
cliente y servidor en `src/lib/auth/password-strength.ts`:

- Mínimo 8 caracteres (máximo 128).
- Al menos una mayúscula, una minúscula, un número y un carácter especial.
- No puede contener el username.

## Panel (/panel)

El panel principal vive en `/panel`, con secciones bajo `/panel/user/:opcion`
(cuenta) y `/panel/admin/:opcion` (staff). Barra lateral con pestañas
(shell en `src/app/panel/layout.tsx`):

- **Perfil** (`/panel`): la portada del panel — avatar (foto guardada en bytea
  en la BD, máx. 512 KB PNG/JPG/WEBP con sniffing del MIME real) y correo
  visible y editable por su dueño (`PATCH /api/profile`, `/api/profile/photo`).
- **Seguridad** (`/panel/user/seguridad`): cambiar contraseña (contraseña actual + nueva con las
  mismas reglas y medidor; endpoint `POST /api/auth/change-password`, rate-limited).
- **Conectadas** (`/panel/user/aplicaciones`): «Aplicaciones conectadas» estilo Google —
  las apps del grupo donde el usuario usa su cuenta (nombre, primera y última vez,
  `GET /api/profile/aplicaciones`). «Desconectar» (`DELETE`, `oidc_disconnect` en el
  historial) borra la autorización y revoca los access tokens de esa app al instante;
  su próximo authorize vuelve a pedir consentimiento.
- **Historial** (`/panel/user/historial`): tabla completa de actividad de los
  ÚLTIMOS 7 DÍAS (política de privacidad: cada entrada a la app — login, 2FA o
  registro — purga de toda la BD los eventos vencidos; `purgeOldActivity()` en
  `activity.ts`, con índice por fecha y limpieza oportunista de respaldo).
- **Admin · Usuarios** (`/panel/admin/usuarios`): solo staff; listado y edición de cuentas
  (username, correo, contraseña, rol, suspensión y sesiones; owner/admin — un
  admin jamás edita a un owner, no asigna admin u owner ni suspende a otro
  admin; las cuentas owner nunca se suspenden).
- **Admin · Email** (`/panel/admin/email`): owner/admin; el correo de TODO el
  grupo sale desde aquí — Atarama Account es el mailer central y las demás
  apps NO configuran el suyo. VER es de owner/admin; ESCRIBIR credenciales
  (guardar/activar/borrar proveedor) es SOLO DEL OWNER. Bloques:
  - **Proveedores** (Resend, Brevo o SMTP genérico): cada uno guarda sus
    variables en una fila cifrada (`EmailConfig.dataEnc`, AES-256-GCM derivado
    de `AUTH_SECRET`, prefijo `v1:`); la API jamás devuelve el secreto, solo un
    resumen enmascarado (`re_…••••1234`) y las variables no secretas. Guardar
    con la API key vacía conserva la guardada (fusión); la activación es
    explícita y EXCLUSIVA: activar un servicio apaga los demás.
    Borrar (`DELETE {provider}`) elimina la fila y desactiva el envío.
  - **Claves de envío**: listado read-only de las claves de las apps
    (`EmailAppKey`) con prefijo y último uso. NO se crean ni revocan aquí:
    cada app registrada en **Aplicaciones** recibe SU clave automáticamente y
    revocar la app revoca la clave.
  - **Enviar mensaje**: botón y modal de envío MANUAL (un destinatario) que
    prueba la configuración de verdad contra el proveedor activo.
- **Admin · Aplicaciones** (`/panel/admin/aplicaciones`): SOLO EL OWNER. El
  registro de apps hermanas (`OidcClient`): registrar una app (nombre + URLs
  de retorno exactas) crea en UNA transacción el cliente OIDC y SU clave de
  email, y devuelve UNA sola vez el `client_secret` y la clave (`acs_…` /
  `atma_…`; en la BD solo viven sus hashes SHA-256). Permite editar las URLs
  de retorno, rotar el secreto (el anterior muere al instante) y REVOCAR la
  app: sin login federado, sin envío y con sus tokens vivos invalidados.
  Cada cambio queda en el historial (`oidc_app`). Los admins no ven esta
  sección ni pueden tocar las credenciales del email (403).

### Inicio de sesión federado (OIDC) — las apps autentican con Atarama Account

Las apps del grupo delegan el login en Atarama Account (flujo
`authorization_code`, OIDC estándar). Configuración con UNA URL
(`/.well-known/openid-configuration`): `GET /api/oidc/authorize` → pantalla de
consentimiento SOLO LA PRIMERA VEZ (`/autorizar`: «La app X recibirá tu id,
nombre, imagen y rol»; después SSO silencioso: con sesión y autorización
previa —`OidcAuthorization`— el authorize entrega el código directamente, y
desconectar la app en el panel devuelve el consentimiento) → código de
**5 minutos y un solo uso** → `POST /api/oidc/token` →
`{access_token (1 h), id_token (RS256, 10 min), scope}` → `GET
/api/oidc/userinfo` con el Bearer devuelve `sub` (id estable), `name`,
`picture` (URL firmada con HMAC expirable de 10 min) y `role`. La firma de los
id_tokens se verifica contra `/api/oidc/jwks` — sin secretos compartidos.
Garantías: `redirect_uri` EXACTO contra las URIs registradas (https; http solo
en localhost), código consumido de forma atómica tras validar
cliente/redirect/expiración/PKCE S256, cuenta suspendida no autoriza, y
revocar la app mata cliente + clave email + access tokens + autorizaciones al
instante. Cada autorización queda en el historial del usuario (`oidc_login`)
y cada desconexión como `oidc_disconnect`.

**→ Guía completa de integración para las apps: [`docs/oidc-para-apps.md`](docs/oidc-para-apps.md)**
(incluye ejemplos listos para pegar: PKCE, canje del código, verificación del
id_token con jose, userinfo y foto).

### Endpoint para las apps hermanas — `POST /api/email/send`

El correo de TODO el grupo sale desde Atarama Account: las demás apps no
configuran proveedor ni guardan API keys de terceros. Envían con SU clave
(`atma_…`, entregada al registrar la app) y Account envía con el proveedor
activo de Admin · Email. Límites por clave: 20 envíos/min y 300/hora (más
120/min por IP como paraguas); cuerpo ≤ 128 KB; ≤ 25 destinatarios; el
REMITENTE siempre es el de la configuración (no se acepta `from`). Cada envío
real queda en la actividad como evento de sistema `email_send`, sujeto a la
retención de 7 días. Códigos: `200` enviado · `400` datos inválidos · `401`
clave inválida/revocada (mismo mensaje) · `413` cuerpo grande · `429` con
`Retry-After` · `503` sin proveedor · `502` el proveedor rechazó.

**→ Guía completa de integración para las apps: [`docs/email-para-apps.md`](docs/email-para-apps.md)**
(incluye tabla de errores, límites y ejemplos curl/fetch con reintento).

Las rutas antiguas `/my-account/*` redirigen a su equivalente en `/panel/*`
(`next.config.ts`). El middleware (`src/proxy.ts`) protege `/panel` y todas sus
subrutas; cada página además recomprueba la sesión (y el rol) en el servidor.

## Solución de problemas

- **P2021: `The table public.User does not exist in the current database`** (versiones antiguas).
  Hoy la app **se repara sola**: antes de la primera consulta comprueba si la tabla `User`
  existe en la BD apuntada y, si falta, la crea (`src/lib/db-bootstrap.ts`, DDL idéntica a
  `db:push`, idempotente, sin tocar datos). Así una rama nueva de Neon, la BD de la integración
  Vercel+Neon o un VPS recién estrenado funcionan al primer uso, sin pasos manuales.
  - `GET /api` informa `"schema":"ok"` cuando está sanado (y lo sana él mismo con el ping).
  - Si viera `"schema":"missing"` de forma persistente, la BD no acepta DDL (permisos) o la
    variable apunta a otra parte: `DATABASE_URL="<cadena>" bun run db:push` sigue siendo el
    arreglo manual.
  - Cambios de ESTRUCTURA (columnas nuevas) sí necesitan `db:push` como siempre.
  - Para auditar una cadena concreta sin arrancar nada:
    `node scripts/check-db-url.mjs "postgresql://..."` — dice si conecta, si la tabla
    existe y qué usuarios hay.

## Despliegue

El código NO cambia entre entornos: solo las 2 variables de entorno deciden dónde vive todo.

### Desarrollo — Vercel + Neon (actual)
1. Importa el repo en Vercel (no hay `.env` en el repo: las variables van en el dashboard).
2. Variables: `DATABASE_URL` (cadena **pooler** de Neon) y `AUTH_SECRET`.
3. La tabla se crea sola al primer uso (bootstrap); `bun run db:push` queda para cambios de esquema.

### Producción — VPS (futuro)
1. **Postgres**: el del sistema o el embebido (`bun run db:start`, no necesita root). `DATABASE_URL` apunta a `localhost`.
2. **Variables**: archivo `.env` junto al proyecto con `DATABASE_URL` y un `AUTH_SECRET` NUEVO.
3. **Arrancar**: `bun install` → `bun run db:push` (una vez) → `bun run build` → `bun run start`.
   El script `start` carga `.env` automáticamente; el servidor escucha en `127.0.0.1:3000`.
4. **TLS + proxy** (obligatorio: la cookie de sesión es `secure` y HSTS ya va activado). Caddy de ejemplo:

   ```
   account.tudominio.com {
       reverse_proxy 127.0.0.1:3000
   }
   ```

5. **Importante**: la app solo debe ser alcanzable por el proxy (firewall al 3000). Así el
   `X-Forwarded-For` lo fija Caddy y nadie puede saltarse el rate-limit suplantando IPs.
6. **Monitoreo**: `GET /api` devuelve `{"ok":true,"database":"up"}` (503 si la BD cae).

## Seguridad de los endpoints

| Medida | Dónde |
|---|---|
| Rate-limit por IP (anti fuerza bruta) | `src/lib/auth/rate-limit.ts` + `guard.ts` |
| Validación estricta de entrada (zod) | `src/lib/auth/validation.ts` |
| Contraseñas hasheadas con bcrypt (cost 12) | `src/lib/auth/password.ts` |
| Sesión JWT en cookie httpOnly + SameSite=Lax | `src/lib/auth/session.ts` |
| Anti-enumeración de usuarios (hash ficticio) | `src/app/api/auth/login/route.ts` |
| Errores genéricos (nunca filtran internos) | `src/lib/auth/guard.ts` |
| Contraseña generada en el servidor (crypto) | `src/app/api/auth/suggest/route.ts` |

## Estructura

```
docs/
├── oidc-para-apps.md         # guía de login federado para las apps hermanas
└── email-para-apps.md        # guía del envío centralizado para las apps hermanas
src/
├── app/
│   ├── page.tsx              # landing + modal (única página)
│   └── api/auth/             # register · login · logout · me · suggest
├── components/
│   ├── auth/                 # modal, formularios, generador de contraseña
│   └── landing/              # navbar, hero
├── hooks/use-session.ts      # estado de sesión
└── lib/
    ├── auth/                 # password · session · rate-limit · validation · guard
    ├── db.ts                 # cliente Prisma
    └── env.ts                # carga de las 2 variables de entorno
```
