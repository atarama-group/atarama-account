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

> Nota Neon + Prisma: usa la cadena **pooler** (`-pooler`) y **sin** `channel_binding=require`
> (parámetro de libpq que el motor de Prisma no soporta). Deja `sslmode=require`.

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
