// Atarama Account — bootstrap del esquema: crea las tablas si faltan.
//
// Por qué existe: la variable DATABASE_URL puede apuntar a una base de datos
// recién creada (otra rama de Neon, una BD nueva de la integración Vercel+Neon,
// un VPS recién estrenado) donde las tablas aún no existen → P2021 al registrar.
// En vez de depurar cuál cadena vive en cada dashboard, la app se repara sola:
//
//   - idempotente: CREATE TABLE / INDEX IF NOT EXISTS (no toca datos nunca);
//   - DDL idéntica a la que genera `prisma db push` (sin drift);
//   - una sola vez por proceso (memoizado) y con reintento si falló antes;
//   - tolera la carrera de dos instancias arrancando a la vez.
//
// Cambios de ESTRUCTURA (columnas nuevas) siguen necesitando `db:push`; aquí
// solo se reproducen los que la app ya gestiona (2FA, email, foto, claves de
// apps); la única excepción son las columnas retiradas de la app, que se
// eliminan aquí con DROP COLUMN IF EXISTS para dejar limpias las BDs de
// versiones viejas.
import type { PrismaClient } from '@prisma/client';

// Igual que la DDL de Prisma: mismos nombres de constraint e índices.
const DDL = [
  `CREATE TABLE IF NOT EXISTS "public"."User" (
    "id"          TEXT NOT NULL,
    "username"    VARCHAR(32) NOT NULL,
    "passwordHash" TEXT NOT NULL,
    "role"        TEXT NOT NULL DEFAULT 'user',
    "createdAt"   TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "User_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_username_key"
    ON "public"."User"("username")`,
  `CREATE TABLE IF NOT EXISTS "public"."Session" (
    "id"         TEXT NOT NULL,
    "userId"     TEXT NOT NULL,
    "userAgent"  TEXT NOT NULL DEFAULT '',
    "ip"         TEXT NOT NULL DEFAULT '',
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastSeenAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "revokedAt"  TIMESTAMP(3),
    CONSTRAINT "Session_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "Session_userId_idx"
    ON "public"."Session"("userId")`,
  `CREATE TABLE IF NOT EXISTS "public"."ActivityLog" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "type"      TEXT NOT NULL,
    "detail"    TEXT NOT NULL DEFAULT '',
    "ip"        TEXT NOT NULL DEFAULT '',
    "userAgent" TEXT NOT NULL DEFAULT '',
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "ActivityLog_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "ActivityLog_userId_createdAt_idx"
    ON "public"."ActivityLog"("userId", "createdAt")`,
  // Purga por fecha (política de retención: el historial solo guarda 7 días
  // y cada entrada a la app purga TODA la BD con deleteMany por createdAt).
  `CREATE INDEX IF NOT EXISTS "ActivityLog_createdAt_idx"
    ON "public"."ActivityLog"("createdAt")`,
  // 2FA (TOTP): columnas nuevas sobre User (idempotentes: si ya existen, nada).
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "twoFactorSecret" VARCHAR(256)`,
  // El secreto ahora va cifrado (v1:iv|tag|ct ≈ 83 chars): ensancha la columna
  // si venía de una versión anterior. Idempotente: si ya es 256, no-op.
  `ALTER TABLE "public"."User" ALTER COLUMN "twoFactorSecret" TYPE VARCHAR(256)`,
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "twoFactorEnabled" BOOLEAN NOT NULL DEFAULT false`,
  // Anti-replay del TOTP: último paso de 30 s consumido.
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "twoFactorLastPeriod" INTEGER`,
  // Correo opcional y único de la cuenta (null = sin correo; Postgres admite
  // varios NULL en un índice único) + última conexión completada.
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "email" VARCHAR(254)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "User_email_key"
    ON "public"."User"("email")`,
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "lastLoginAt" TIMESTAMP(3)`,
  // Suspensión de cuentas desde Admin · Usuarios (null = cuenta activa).
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "suspendedAt" TIMESTAMP(3)`,
  // Perfil: foto guardada en bytea (bytes + MIME real por sniffing + marca de
  // tiempo para invalidar la caché del <img>). El "cargo" del perfil se retiró
  // (los roles los asigna el staff desde Admin · Usuarios): esta línea limpia
  // la columna abandonada de las BDs que la crearon con versiones viejas.
  `ALTER TABLE "public"."User" DROP COLUMN IF EXISTS "cargo"`,
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "photo" BYTEA`,
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "photoType" VARCHAR(32)`,
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "photoUpdatedAt" TIMESTAMP(3)`,
  // Email (Admin · Email): una fila por proveedor (resend | brevo | smtp).
  // dataEnc es el JSON de variables CIFRADO con secret-box (AES-256-GCM):
  // ni API keys ni contraseñas SMTP en claro en la BD.
  `CREATE TABLE IF NOT EXISTS "public"."EmailConfig" (
    "id"        TEXT NOT NULL,
    "provider"  TEXT NOT NULL,
    "dataEnc"   VARCHAR(2048) NOT NULL,
    "active"    BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailConfig_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "EmailConfig_provider_key"
    ON "public"."EmailConfig"("provider")`,
  // Claves de envío de las apps hermanas (POST /api/email/send con
  // Authorization: Bearer). La clave cruda jamás se guarda: keyHash es su
  // SHA-256 y keyPrefix un fragmento legible para reconocerla en la UI.
  `CREATE TABLE IF NOT EXISTS "public"."EmailAppKey" (
    "id"         TEXT NOT NULL,
    "name"       VARCHAR(64) NOT NULL,
    "keyHash"    VARCHAR(64) NOT NULL,
    "keyPrefix"  VARCHAR(16) NOT NULL,
    "createdBy"  TEXT NOT NULL DEFAULT '',
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt"  TIMESTAMP(3),
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailAppKey_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "EmailAppKey_name_key"
    ON "public"."EmailAppKey"("name")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "EmailAppKey_keyHash_key"
    ON "public"."EmailAppKey"("keyHash")`,
  // Los eventos de SISTEMA (envíos que piden las apps con su clave) no tienen
  // cuenta detrás: userId pasa a nullable. Idempotente: DROP NOT NULL sobre una
  // columna ya nullable es un no-op.
  `ALTER TABLE "public"."ActivityLog" ALTER COLUMN "userId" DROP NOT NULL`,
  `CREATE TABLE IF NOT EXISTS "public"."RecoveryCode" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "codeHash"  VARCHAR(64) NOT NULL,
    "usedAt"    TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "RecoveryCode_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "RecoveryCode_codeHash_key"
    ON "public"."RecoveryCode"("codeHash")`,
  `CREATE INDEX IF NOT EXISTS "RecoveryCode_userId_idx"
    ON "public"."RecoveryCode"("userId")`,
  // Tokens de recuperación de contraseña (¿Olvidaste tu contraseña?): un solo
  // uso, 30 minutos, SOLO el hash SHA-256 del token.
  `CREATE TABLE IF NOT EXISTS "public"."PasswordResetToken" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "usedAt"    TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PasswordResetToken_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PasswordResetToken_tokenHash_key"
    ON "public"."PasswordResetToken"("tokenHash")`,
  `CREATE INDEX IF NOT EXISTS "PasswordResetToken_userId_idx"
    ON "public"."PasswordResetToken"("userId")`,
  // Códigos de verificación de correo (6 dígitos, 10 min): el usuario confirma
  // su dirección antes de que habilite la recuperación de la cuenta.
  `CREATE TABLE IF NOT EXISTS "public"."EmailVerificationToken" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "email"     VARCHAR(254) NOT NULL,
    "codeHash"  VARCHAR(64) NOT NULL,
    "usedAt"    TIMESTAMP(3),
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "EmailVerificationToken_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "EmailVerificationToken_userId_email_idx"
    ON "public"."EmailVerificationToken"("userId", "email")`,
  // La clave de email de una app hermana enlaza con su cliente OIDC
  // (Admin · Aplicaciones): null = clave huérfana de versiones anteriores.
  `ALTER TABLE "public"."EmailAppKey" ADD COLUMN IF NOT EXISTS "oidcClientId" VARCHAR(48)`,
  `CREATE INDEX IF NOT EXISTS "EmailAppKey_oidcClientId_idx"
    ON "public"."EmailAppKey"("oidcClientId")`,
  // Pagos (Admin · Pagos): MISMA arquitectura que el correo. Una fila por
  // proveedor (mercadopago) con sus variables CIFRADAS en dataEnc, y las
  // claves de cobro de las apps hermanas (POST /api/payments, Bearer atpa_…):
  // la cruda jamás se guarda — keyHash es su SHA-256, keyPrefix es legible.
  `CREATE TABLE IF NOT EXISTS "public"."MercadoPagoConfig" (
    "id"        TEXT NOT NULL,
    "provider"  TEXT NOT NULL,
    "dataEnc"   VARCHAR(2048) NOT NULL,
    "active"    BOOLEAN NOT NULL DEFAULT false,
    "updatedBy" TEXT NOT NULL DEFAULT '',
    "updatedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "MercadoPagoConfig_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "MercadoPagoConfig_provider_key"
    ON "public"."MercadoPagoConfig"("provider")`,
  `CREATE TABLE IF NOT EXISTS "public"."PaymentAppKey" (
    "id"         TEXT NOT NULL,
    "name"       VARCHAR(64) NOT NULL,
    "keyHash"    VARCHAR(64) NOT NULL,
    "keyPrefix"  VARCHAR(16) NOT NULL,
    "oidcClientId" VARCHAR(48),
    "createdBy"  TEXT NOT NULL DEFAULT '',
    "lastUsedAt" TIMESTAMP(3),
    "revokedAt"  TIMESTAMP(3),
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "PaymentAppKey_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PaymentAppKey_name_key"
    ON "public"."PaymentAppKey"("name")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "PaymentAppKey_keyHash_key"
    ON "public"."PaymentAppKey"("keyHash")`,
  `CREATE INDEX IF NOT EXISTS "PaymentAppKey_oidcClientId_idx"
    ON "public"."PaymentAppKey"("oidcClientId")`,
  // Créditos (Mis créditos): la moneda interna del grupo en CÉNTIMOS de sol.
  // CreditAccount = saldo vivo (una fila por usuario, creada con la primera
  // recarga); CreditTransaction = el libro completo (recargas PENDIENTE →
  // confirmada por verificación contra MP, y gastos de las apps con signo
  // negativo). DDL plano, sin FK, igual que el resto.
  `CREATE TABLE IF NOT EXISTS "public"."CreditAccount" (
    "id"           TEXT NOT NULL,
    "userId"       TEXT NOT NULL,
    "balanceCents" INTEGER NOT NULL DEFAULT 0,
    "updatedAt"    TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "CreditAccount_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CreditAccount_userId_key"
    ON "public"."CreditAccount"("userId")`,
  `CREATE TABLE IF NOT EXISTS "public"."CreditTransaction" (
    "id"                TEXT NOT NULL,
    "userId"            TEXT NOT NULL,
    "type"              TEXT NOT NULL,
    "status"            TEXT NOT NULL DEFAULT 'pending',
    "amountCents"       INTEGER NOT NULL,
    "requestedCents"    INTEGER,
    "sourceApp"         TEXT NOT NULL DEFAULT '',
    "appId"             TEXT,
    "externalReference" TEXT,
    "mpPaymentId"       TEXT,
    "detail"            TEXT NOT NULL DEFAULT '',
    "createdAt"         TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "confirmedAt"       TIMESTAMP(3),
    CONSTRAINT "CreditTransaction_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CreditTransaction_externalReference_key"
    ON "public"."CreditTransaction"("externalReference")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CreditTransaction_mpPaymentId_key"
    ON "public"."CreditTransaction"("mpPaymentId")`,
  `CREATE INDEX IF NOT EXISTS "CreditTransaction_userId_createdAt_idx"
    ON "public"."CreditTransaction"("userId", "createdAt")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "CreditTransaction_appId_externalReference_key"
    ON "public"."CreditTransaction"("appId", "externalReference")`,
  // Apps hermanas registradas para INICIAR SESIÓN con Atarama Account (OIDC):
  // el "registro de clientes" del proveedor. El secreto solo como hash.
  `CREATE TABLE IF NOT EXISTS "public"."OidcClient" (
    "id"              TEXT NOT NULL,
    "name"            VARCHAR(64) NOT NULL,
    "clientId"        VARCHAR(48) NOT NULL,
    "clientSecretHash" VARCHAR(64) NOT NULL,
    "redirectUris"    TEXT NOT NULL,
    "createdBy"       TEXT NOT NULL DEFAULT '',
    "lastAuthAt"      TIMESTAMP(3),
    "revokedAt"       TIMESTAMP(3),
    "createdAt"       TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OidcClient_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OidcClient_name_key"
    ON "public"."OidcClient"("name")`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OidcClient_clientId_key"
    ON "public"."OidcClient"("clientId")`,
  // Códigos de autorización: 5 minutos y UN solo uso (usedAt). Solo el hash.
  `CREATE TABLE IF NOT EXISTS "public"."OidcCode" (
    "id"            TEXT NOT NULL,
    "codeHash"      VARCHAR(64) NOT NULL,
    "clientId"      VARCHAR(48) NOT NULL,
    "userId"        TEXT NOT NULL,
    "redirectUri"   VARCHAR(300) NOT NULL,
    "scope"         VARCHAR(64) NOT NULL DEFAULT 'openid profile',
    "nonce"         VARCHAR(128) NOT NULL DEFAULT '',
    "codeChallenge" VARCHAR(64) NOT NULL DEFAULT '',
    "expiresAt"     TIMESTAMP(3) NOT NULL,
    "usedAt"        TIMESTAMP(3),
    "createdAt"     TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OidcCode_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OidcCode_codeHash_key"
    ON "public"."OidcCode"("codeHash")`,
  `CREATE INDEX IF NOT EXISTS "OidcCode_clientId_idx"
    ON "public"."OidcCode"("clientId")`,
  // Retención: la purga de vencidos (cada authorize) filtra por expiresAt.
  `CREATE INDEX IF NOT EXISTS "OidcCode_expiresAt_idx"
    ON "public"."OidcCode"("expiresAt")`,
  // Access tokens OIDC (Bearer del userinfo): hash, 1 hora, revocables.
  `CREATE TABLE IF NOT EXISTS "public"."OidcToken" (
    "id"        TEXT NOT NULL,
    "tokenHash" VARCHAR(64) NOT NULL,
    "clientId"  VARCHAR(48) NOT NULL,
    "userId"    TEXT NOT NULL,
    "expiresAt" TIMESTAMP(3) NOT NULL,
    "revokedAt" TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OidcToken_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OidcToken_tokenHash_key"
    ON "public"."OidcToken"("tokenHash")`,
  `CREATE INDEX IF NOT EXISTS "OidcToken_clientId_idx"
    ON "public"."OidcToken"("clientId")`,
  `CREATE INDEX IF NOT EXISTS "OidcToken_expiresAt_idx"
    ON "public"."OidcToken"("expiresAt")`,
  // «Aplicaciones conectadas»: qué cuenta autorizó a qué app (SSO silencioso
  // mientras exista la fila; desconectar la borra y mata sus tokens).
  `CREATE TABLE IF NOT EXISTS "public"."OidcAuthorization" (
    "id"                TEXT NOT NULL,
    "clientId"          VARCHAR(48) NOT NULL,
    "userId"            TEXT NOT NULL,
    "firstAuthorizedAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "lastAuthorizedAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OidcAuthorization_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OidcAuthorization_userId_clientId_key"
    ON "public"."OidcAuthorization"("userId", "clientId")`,
  `CREATE INDEX IF NOT EXISTS "OidcAuthorization_clientId_idx"
    ON "public"."OidcAuthorization"("clientId")`,
  // Clave RSA de firma de id_tokens (RS256): kid para el JWKS, privada como
  // JWK JSON. Se crea al primer uso; rotación futura añade otra y el JWKS
  // sirve ambas mientras haya tokens vivos.
  `CREATE TABLE IF NOT EXISTS "public"."OidcSigningKey" (
    "id"         TEXT NOT NULL,
    "kid"        VARCHAR(16) NOT NULL,
    "privateJwk" TEXT NOT NULL,
    "createdAt"  TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "OidcSigningKey_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE UNIQUE INDEX IF NOT EXISTS "OidcSigningKey_kid_key"
    ON "public"."OidcSigningKey"("kid")`,
  // Preferencias de notificación (v6.9): seguridad SIEMPRE sale (no hay
  // columna); las otras tres categorías el usuario las apaga y enciende.
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "notifyMoney" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "notifySupport" BOOLEAN NOT NULL DEFAULT true`,
  `ALTER TABLE "public"."User" ADD COLUMN IF NOT EXISTS "notifyApps" BOOLEAN NOT NULL DEFAULT true`,
  // Notificaciones que las apps hermanas dejan en Atarama Account (v6.9):
  // POST /api/apps/notifications con Basic auth del client_id + secret.
  `CREATE TABLE IF NOT EXISTS "public"."AppNotification" (
    "id"        TEXT NOT NULL,
    "userId"    TEXT NOT NULL,
    "clientId"  VARCHAR(48) NOT NULL,
    "appName"   VARCHAR(64) NOT NULL,
    "kind"      VARCHAR(40) NOT NULL DEFAULT 'general',
    "title"     VARCHAR(120) NOT NULL,
    "body"      VARCHAR(1000) NOT NULL,
    "url"       VARCHAR(300) NOT NULL,
    "readAt"    TIMESTAMP(3),
    "createdAt" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    CONSTRAINT "AppNotification_pkey" PRIMARY KEY ("id")
  )`,
  `CREATE INDEX IF NOT EXISTS "AppNotification_userId_createdAt_idx"
    ON "public"."AppNotification"("userId", "createdAt")`,
];

// Códigos de error Postgres que significan "otra instancia ya lo creó".
const RACE_CODES = new Set(['42P07', '42710', '23505']); // duplicate_table/object/unique

let done: Promise<void> | null = null;
let loggedError = false;

/** Ejecuta el bootstrap una sola vez por proceso; reintenta si falló antes. */
export function ensureSchema(client: PrismaClient): Promise<void> {
  done ??= (async () => {
    try {
      await client.$transaction(DDL.map((ddl) => client.$executeRawUnsafe(ddl)));
    } catch (error) {
      const code = (error as { code?: string }).code;
      if (code && RACE_CODES.has(code)) return; // otra instancia lo creó: OK
      done = null; // permite reintento en la siguiente consulta
      if (!loggedError) {
        loggedError = true;
        console.error('[db-bootstrap] No se pudo crear la tabla User:', error);
      }
      throw error;
    }
  })();
  return done;
}
