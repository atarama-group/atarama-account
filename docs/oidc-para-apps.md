# Guía OIDC para las apps de Atarama Group

Cómo hacer que **tu app autentique con Atarama Account** en lugar de tener su
propio sistema de cuentas. Es OIDC estándar (flujo `authorization_code`), así
que cualquier librería madura lo entiende — pero también se integra a mano con
~60 líneas, como se muestra abajo.

> **URL base**: en los ejemplos, `https://account.tudominio.com` es la URL
> desplegada de Atarama Account. Sustitúyela por la real del entorno.

---

## 1. Antes de empezar: registrar tu app

El **owner** registra la app en **Admin · Aplicaciones** del panel
(`/panel/admin/aplicaciones`): nombre + **URLs de retorno exactas**. Al
guardar, entrega **UNA sola vez**:

| Credencial | Formato | Para qué |
|---|---|---|
| `client_id` | público | identifica tu app en el flujo |
| `client_secret` | `acs_…` | autentica el canje del código (guárdalo en tu backend/vault) |
| Clave de email | `atma_…` | para `POST /api/email/send` (ver `docs/email-para-apps.md`) |

En la BD solo viven los **hashes SHA-256** de las claves: si se pierde el
`client_secret`, se rota desde el mismo panel (el anterior muere al instante).

**Reglas del `redirect_uri`**:

- Coincidencia **EXACTA** (protocolo, host, puerto y path) contra lo
  registrado — ni comodines ni sufijos.
- `https` obligatorio; `http` solo aceptado para `localhost` (desarrollo).
- Puedes registrar varias (dev, staging, producción) y editarlas luego desde
  el panel sin tocar credenciales.

---

## 2. Descubrimiento: una URL y ya está

Tu librería OIDC se configura con el documento de descubrimiento:

```
GET https://account.tudominio.com/.well-known/openid-configuration
```

```json
{
  "issuer": "https://account.tudominio.com",
  "authorization_endpoint": "https://account.tudominio.com/api/oidc/authorize",
  "token_endpoint": "https://account.tudominio.com/api/oidc/token",
  "userinfo_endpoint": "https://account.tudominio.com/api/oidc/userinfo",
  "jwks_uri": "https://account.tudominio.com/api/oidc/jwks",
  "response_types_supported": ["code"],
  "grant_types_supported": ["authorization_code"],
  "id_token_signing_alg_values_supported": ["RS256"],
  "scopes_supported": ["openid", "profile"],
  "token_endpoint_auth_methods_supported": ["client_secret_post", "client_secret_basic"],
  "code_challenge_methods_supported": ["S256"],
  "claims_supported": ["sub", "name", "picture", "role", "email", "email_verified", "updated_at"]
}
```

Scopes soportados: **`openid profile`** (van juntos por defecto; pedir más
devuelve `invalid_scope`). Las JWKS van con `Cache-Control: public,
max-age=300`.

---

## 3. El flujo, paso a paso

```
Navegador                Tu app (backend)              Atarama Account
   │                            │                              │
   │ 1. "Entrar con Atarama"    │                              │
   │ ────────────────────────── │  2. 302 → /api/oidc/authorize│
   │                            │     ?client_id&redirect_uri  │
   │                            │     &state&nonce&PKCE        │
   │ 3. El navegador abre el authorize:                        │
   │    · sin sesión → login y vuelta automática               │
   │    · con sesión y PRIMERA VEZ → pantalla de consentimiento│
   │    · con sesión y ya autorizó antes → código DIRECTO      │
   │      (SSO silencioso, sin pantalla — como Google)         │
   │ 4. El usuario pulsa «Autorizar» (solo la primera vez)     │
   │ 5. 302 → https://tu-app.com/callback?code=…&state=…       │
   │                            │                              │
   │ 6. Tu backend valida state │  7. POST /api/oidc/token     │
   │                            │     code + client_secret     │
   │                            │     (+ code_verifier)        │
   │                            │  ← access_token + id_token   │
   │                            │                              │
   │ 8. Verifica id_token (RS256, iss, aud, exp, nonce)        │
   │ 9. GET /api/oidc/userinfo (Bearer) → sub, name, picture, email… │
```

**No hay logout federado todavía**: la sesión de Atarama Account vive en su
propio dominio; tu app gestiona su sesión local de forma independiente.

### El usuario puede desconectarte (y no pasa nada grave)

Como Google, Atarama Account tiene «Aplicaciones conectadas»: el usuario ve en
su panel (`/panel/user/aplicaciones`) cada app donde usa su cuenta y puede
**desconectarla**. Consecuencias para tu app:

- Sus **access tokens caducan al instante** (userinfo empieza a devolver 401).
- La próxima vez que mandes al usuario al authorize, vuelve la pantalla de
  consentimiento (de nuevo «primera vez»).
- No hay que hacer nada especial: **trata `invalid_grant`/401 de userinfo como
  «vuelve a hacer login federado»** y el flujo se recupera solo.

### Paso 2 — mandar al usuario al authorize

Parámetros (GET, querystring):

| Parámetro | Obligatorio | Detalle |
|---|---|---|
| `response_type` | sí | siempre `code` |
| `client_id` | sí | el tuyo |
| `redirect_uri` | sí | EXACTO a lo registrado |
| `scope` | no | default `openid profile` (lo recomendado) |
| `state` | recomendado | anti-CSRF; ≤ 300 chars; devuelve tal cual |
| `nonce` | recomendado | se clava en el id_token; ≤ 128 chars |
| `code_challenge` + `code_challenge_method` | recomendado | PKCE, **solo `S256`** |

Generación de `state`, `nonce` y PKCE (Node 18+ / Bun, sin dependencias):

```js
import { randomBytes, createHash } from 'node:crypto';

const state  = randomBytes(16).toString('base64url');
const nonce  = randomBytes(16).toString('base64url');
const verifier = randomBytes(32).toString('base64url');          // ~43 chars
const challenge = createHash('sha256').update(verifier).digest('base64url');
```

Guarda `state`, `nonce` y `verifier` en la sesión efímera del navegador
(cookie httpOnly a corto plazo funciona) y redirige:

```js
const authUrl = new URL(`${BASE}/api/oidc/authorize`);
authUrl.searchParams.set('response_type', 'code');
authUrl.searchParams.set('client_id', CLIENT_ID);
authUrl.searchParams.set('redirect_uri', REDIRECT_URI);
authUrl.searchParams.set('scope', 'openid profile');
authUrl.searchParams.set('state', state);
authUrl.searchParams.set('nonce', nonce);
authUrl.searchParams.set('code_challenge', challenge);
authUrl.searchParams.set('code_challenge_method', 'S256');
return Response.redirect(authUrl.toString(), 302);
```

### Paso 5 — errores que llegan a TU callback

Si algo falla tras validar el cliente, el `redirect_uri` de vuelta recibe
`?error=…&error_description=…&state=…` (sin `code`):

| `error` | Cuándo |
|---|---|
| `unsupported_response_type` | algo distinto de `code` |
| `invalid_scope` | un scope fuera de `openid profile` |
| `invalid_request` | PKCE sin `code_challenge_method=S256`, etc. |

Un `client_id` o `redirect_uri` **desconocidos NO redirigen**: el usuario ve
una página de error en Atarama Account (nunca se usa un `redirect_uri` que no
esté registrado al 100 %).

### Paso 7 — canjear el código por tokens

`POST {BASE}/api/oidc/token` con `Content-Type:
application/x-www-form-urlencoded`. Dos formas de autenticarte (elige una):
**Basic** (`Authorization: Basic base64(client_id:client_secret)`) o
**post** (`client_id` + `client_secret` en el cuerpo).

```js
const res = await fetch(`${BASE}/api/oidc/token`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
  body: new URLSearchParams({
    grant_type: 'authorization_code',
    code: code,                        // de la query del callback
    redirect_uri: REDIRECT_URI,        // EXACTAMENTE el mismo del paso 2
    client_id: CLIENT_ID,
    client_secret: CLIENT_SECRET,
    ...(verifier ? { code_verifier: verifier } : {}),
  }),
});
if (!res.ok) throw new Error(`token endpoint: ${res.status}`);
const tokens = await res.json();
// { access_token, token_type: "Bearer", expires_in: 3600,
//   id_token, scope: "openid profile" }
```

**El `redirect_uri` debe ser idéntico al del paso 2** — si no, `invalid_grant`.

Errores RFC 6749 (`{ error, error_description }`, JSON):

| Status | `error` | Cuándo |
|---|---|---|
| 400 | `invalid_request` | falta un parámetro |
| 400 | `unsupported_grant_type` | algo distinto de `authorization_code` |
| 400 | `invalid_grant` | código inválido, expirado (>5 min), ya usado o PKCE que no cuadra — mensaje siempre genérico |
| 401 | `invalid_client` | `client_id`/`client_secret` mal o app revocada |

TTLs: el **código** vive 5 minutos y se gasta UNA vez (gasto atómico: dos
canjes concurrentes, uno gana). El **access_token** vive **1 hora**. El
**id_token**, **10 minutos**.

### Paso 8 — verificar el id_token

RS256 con las claves públicas de `/api/oidc/jwks` — **sin secretos
compartidos**. Con `jose`:

```js
import { createRemoteJWKSet, jwtVerify } from 'jose';

const JWKS = createRemoteJWKSet(new URL(`${BASE}/api/oidc/jwks`));

const { payload } = await jwtVerify(tokens.id_token, JWKS, {
  issuer: BASE,        // iss: la URL base, tal cual el discovery
  audience: CLIENT_ID, // aud: tu client_id
  algorithms: ['RS256'], // clava el algoritmo: nunca aceptes otro
});

if (nonce && payload.nonce !== nonce) throw new Error('nonce no coincide');
```

Payload del id_token:

| Claim | Valor |
|---|---|
| `iss` | la URL base de Atarama Account |
| `aud` | tu `client_id` |
| `iat` / `exp` | emisión / caducidad (**10 min**) |
| `nonce` | el que enviaste, tal cual (solo si lo enviaste) |
| `sub` | **id estable del usuario** (no cambia jamás: úsalo como FK) |
| `name` | su username |
| `picture` | URL firmada de su foto (o `""` si no tiene) |
| `role` | `owner` · `admin` · `support` · `user` |
| `email` | su correo, SOLO si está VERIFICADO en Atarama Account (v6.5). Sin correo verificado el claim NO aparece — un correo sin confirmar no es identidad |
| `email_verified` | `true` (va junto a `email`) |
| `updated_at` | época (segundos) de la última foto o creación |

`sub` es lo que guardas como identificador del usuario; `name` y `role`
pueden cambiar (relee `userinfo` si te importan al día).

### Paso 9 — userinfo

```js
const res = await fetch(`${BASE}/api/oidc/userinfo`, {
  headers: { Authorization: `Bearer ${tokens.access_token}` }, // 1 hora
});
const user = await res.json();
// { sub, name, picture, role, email, email_verified, updated_at }
```

La **foto** no es pública: `picture` es
`{BASE}/api/oidc/photo/<sub>?exp=<época>&sig=<HMAC>` y caduca en **10
minutos**. Si vence (o `picture === ""`), vuelve a pedir `userinfo` — no
intentes construir la URL tú mismo: la firma la hace Account.

---

## 4. Garantías del lado Account (lo que ya está blindado)

- **`redirect_uri` exacto** y https (http solo localhost); un URI no
  registrado jamás recibe nada.
- **Código de un uso por hash**: un robo de la BD no entrega códigos válidos;
  el gasto es atómico (replay imposible).
- **Cuenta suspendida no autoriza** ni canjea (comprobación fresca en BD en
  cada paso).
- **Revocar la app** desde el panel mata al instante cliente, clave de email
  y access tokens vivos.
- Rate limits por IP: authorize 60/min, consent 10/min, token 30/min,
  userinfo y foto 120/min. Respuestas 429 con `Retry-After`.
- El consentimiento muestra el nombre de la app y qué recibirá
  (id, nombre, imagen y rol) antes de aceptar — SOLO la primera vez: si el
  usuario ya autorizó a tu app, el authorize entrega código directamente
  (SSO silencioso).
- Cada autorización queda en el historial del usuario como `oidc_login`, y el
  usuario ve tu app en «Aplicaciones conectadas» y puede desconectarse cuando
  quiera (sus tokens mueren al instante; tu próximo authorize vuelve a pedir
  consentimiento).

---

## 5. Probar tu integración en local

1. Arranca Account en local (`bun run dev`, puerto 3000).
2. Registra tu app (http://localhost:PUERTO/callback es válido en dev).
3. Haz el flujo completo con tu app en otro puerto.

Los endpoints se comportan igual en producción; solo cambia la URL base y el
https de tus callbacks. La suite interna `scripts/qa-oidc.sh` del repo
ejercita el flujo completo (PKCE, replay, revocación, Basic y post) si quieres
ver casos límite.

---

## 6. Checklist de integración

- [ ] App registrada en Admin · Aplicaciones; `client_secret` en un secreto del backend (nunca en el frontend).
- [ ] `redirect_uri` registrados EXACTOS (dev y producción).
- [ ] `state` + `nonce` generados y verificados en cada login.
- [ ] PKCE S256 activado.
- [ ] id_token verificado con JWKS (`RS256` clavado, `iss`, `aud`, `exp`, `nonce`).
- [ ] `sub` guardado como id del usuario; `name`/`role` refrescados al vuelo.
- [ ] `picture` re-obtenida vía userinfo cuando caduca (10 min).
- [ ] Errores `invalid_grant`/`invalid_client` y 401 de userinfo tratados como «vuelve a hacer login federado» (el usuario puede desconectar tu app desde su panel: el flujo se recupera solo).
- [ ] La sesión local de tu app se gestiona aparte (no hay logout federado).
