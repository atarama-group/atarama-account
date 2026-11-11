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
- **admin**: personas de confianza — gestión de usuarios y configuración (panel futuro).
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

Los permisos por rol (qué puede hacer cada uno) llegarán con el panel de
administración; hoy el rol es identidad, no permisos.

## Contraseñas

Al registrarse, cada uno elige: **generada por el sistema** (por defecto, slider
de 8-64 caracteres) o **escrita por el usuario**, con medidor de fuerza y
checklist en vivo. En ambos casos valen las mismas reglas, compartidas por
cliente y servidor en `src/lib/auth/password-strength.ts`:

- Mínimo 8 caracteres (máximo 128).
- Al menos una mayúscula, una minúscula, un número y un carácter especial.
- No puede contener el username.

## Panel de cuenta (/my-account)

El panel tiene barra lateral con pestañas (shell en `layout.tsx`):

- **Resumen** (`/my-account`): datos de la cuenta y atajos.
- **Seguridad** (`/my-account/seguridad`): cambiar contraseña (contraseña actual + nueva con las
  mismas reglas y medidor; endpoint `POST /api/auth/change-password`, rate-limited).
- **Sesiones**, **Notificaciones** y **Zona de peligro**: propuestas, visibles como "pronto".

El middleware (`src/proxy.ts`) protege `/my-account` y todas sus subrutas; cada página además
recomprueba la sesión en el servidor.

## Solución de problemas

- **P2021: `The table public.User does not exist in the current database`** (al registrar o entrar).
  La app conecta bien, pero apunta a una base de datos donde NUNCA se creó la tabla: suele pasar
  cuando Vercel usa otra base de Neon (rama de producción o la BD que crea la integración
  Vercel+Neon) distinta de la del desarrollo. Compruébalo en `GET /api`: si responde
  `"schema":"missing"`, es esto. Arreglo — crea la tabla en ESA base de datos con su propia cadena
  (cópiala de Vercel → Settings → Environment Variables → `DATABASE_URL`):

  ```bash
  DATABASE_URL="<cadena de Vercel>" bun run db:push
  ```

  Vuelve a `GET /api`: debe decir `"schema":"ok"`. Recuerda que cada base de datos tiene sus
  usuarios: en la de producción, reclama `owner` nada más crear la tabla.

  Para auditar una cadena concreta sin arrancar nada:
  `node scripts/check-db-url.mjs "postgresql://..."` — dice si conecta, si la tabla
  existe y qué usuarios hay. OJO: si la cadena del dashboard de Vercel NO es la misma
  que te da Neon (u otro equipo la cambió), Vercel estará conectando a otra base:
  compara el trozo `ep-xxxx` del host en ambas.

## Despliegue

El código NO cambia entre entornos: solo las 2 variables de entorno deciden dónde vive todo.

### Desarrollo — Vercel + Neon (actual)
1. Importa el repo en Vercel (no hay `.env` en el repo: las variables van en el dashboard).
2. Variables: `DATABASE_URL` (cadena **pooler** de Neon) y `AUTH_SECRET`.
3. La tabla se crea UNA sola vez: `DATABASE_URL="<neon>" bun run db:push` desde local.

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
| Sesión JWT en cookie httpOnly + SameSite=Strict | `src/lib/auth/session.ts` |
| Anti-enumeración de usuarios (hash ficticio) | `src/app/api/auth/login/route.ts` |
| Errores genéricos (nunca filtran internos) | `src/lib/auth/guard.ts` |
| Contraseña generada en el servidor (crypto) | `src/app/api/auth/suggest/route.ts` |

## Estructura

```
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
