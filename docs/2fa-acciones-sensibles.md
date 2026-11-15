# 2FA — qué acciones merecen confirmación con el segundo factor

> Auditoría v5.3 de Atarama Account. Recorre TODAS las secciones de usuario y
> staff, clasifica cada acción y deja la decisión implementada: las acciones
> marcadas **SÍ** hoy vuelven a pedir un código cuando la cuenta tiene la
> verificación en dos pasos activada (*step-up*, el patrón de Google).

## El principio

Una sesión viva (cookie firmada) basta para **navegar y leer**. Pero las
acciones que tocan **credenciales, identidad o dinero** re-piden el segundo
factor: si alguien roba una sesión (malware, sesión dejada abierta, cookie
filtrada), la sesión sola ya no alcanza para tomar la cuenta ni para mover
saldos.

La regla de decisión para clasificar una acción:

1. **¿Cambia credenciales de acceso?** (contraseña, correo, 2FA misma) → SÍ.
2. **¿Cambia identidad o el acceso de OTROS?** (rol, suspensión, sesiones de
   otra cuenta) → SÍ.
3. **¿Mueve dinero o toca el libro?** (acreditar depósito, ajustar saldo) → SÍ.
4. **¿Borra evidencia?** (historial de actividad) → SÍ.
5. Todo lo demás (cosmético, reversible, de solo lectura o una máquina sin
   teclado detrás) → NO, con su justificación en la matriz.

## El alta: sí hay QR (respuesta a la duda)

El alta del 2FA funciona así en **Perfil → Seguridad → Verificación en dos
pasos → Activar**:

1. El servidor genera un secreto TOTP (20 bytes base32, RFC 4226) cifrado en
   reposo y devuelve la URI `otpauth://totp/Atarama:usuario?...`.
2. El modal **pinta ese URI como QR** (`react-qr-code`, sin CDN: el código QR
   se dibuja en el cliente) — ese es el primer QR que escanea Google
   Authenticator / Authy / Microsoft Authenticator. Debajo queda el secreto en
   claro para escribirlo a mano si no hay cámara.
3. Se confirma con un código de 6 dígitos (paso 1 del modal): sin confirmación
   el secreto queda INACTIVO — un alta abandonada no protege ni estorba.
4. Se muestran los 10 códigos de recuperación UNA vez (solo vive su hash).

## Matriz — USUARIO (Perfil, Seguridad, Conectadas, Historial, Mis créditos)

| Acción | Ruta | ¿2FA? | Estado |
| --- | --- | --- | --- |
| **Eliminar la cuenta y todo su rastro** (Zona de peligro) | `DELETE /api/profile/account` | **SÍ — la acción más sensible** (contraseña + código; borra saldo, libro, comprobantes con imagen, historial, sesiones y accesos de apps; owner/admin bloqueado desde el panel) | v5.4: nueva |
| Cambiar contraseña | `POST /api/auth/change-password` | **SÍ** (contraseña actual + código) | v5.3: step-up nuevo |
| Cambiar/quitar correo propio | `PATCH /api/profile` | **SÍ** (ancla identidad y recuperación) | v5.3: step-up nuevo |
| Desactivar 2FA | `POST /api/auth/2fa/disable` | **SÍ** (contraseña + código; acepta recuperación si perdió la app) | ya existía |
| Regenerar códigos de recuperación | `POST /api/auth/2fa/regenerate` | **SÍ** (código TOTP) | ya existía |
| Cerrar sesiones en otros dispositivos (una o todas) | `DELETE /api/auth/sessions` | **SÍ** (cerrar la sesión ACTUAL = salir, sin código) | v5.3: step-up nuevo |
| Borrar un evento / vaciar el historial | `DELETE /api/auth/activity` | **SÍ** (anti-forense: quien entra sin permiso borra sus rastros) | v5.3: step-up nuevo |
| Activar 2FA | `POST /api/auth/2fa/enable` | por diseño: confirma el alta con un código (no es step-up) | ya existía |
| Cambiar foto de perfil | `PATCH /api/profile/photo` | NO (cosmético y reversible) | — |
| Conectar app hermana (consentimiento OIDC) | `GET /api/oidc/authorize` | NO (es un login federado: la app autentica y pide consentimiento) | — |
| Desconectar app conectada | `DELETE /api/profile/aplicaciones` | NO (reversible, sin dinero ni identidad; endurecible en fase 2) | — |
| Crear enlace de recarga (MercadoPago) | `POST /api/credits/recharge` | NO (no mueve dinero: crea una intención pendiente; el abono solo entra verificado contra MP) | — |
| Subir comprobante Yape/Plin | `POST /api/credits/deposits` | NO (crea un ticket «en revisión»; no abona nada por sí mismo) | — |
| «Verificar» recarga pendiente | `POST /api/credits/verify` | NO (re-consulta la API de MP; jamás inventa un abono) | — |
| Descargar historial (JSON) | `GET /api/auth/activity?export=json` | NO (lectura de datos propios) | — |
| Gasto de una app hermana con clave de cobro | `POST /api/credits/spend` | MÁQUINA (no hay quien teclee un código): protegido por clave de cobro + chequeo de fondos atómico + libro con signo | — |

## Matriz — STAFF (Admin · Usuarios, Depósitos, Email, Pagos, Aplicaciones)

| Acción | Ruta | ¿2FA? | Estado |
| --- | --- | --- | --- |
| Editar cuenta ajena (username, correo, contraseña, **rol**, suspensión, **saldo**) | `PATCH /api/admin/users/[id]` | **SÍ** (código del staff que edita) | v5.3: step-up nuevo |
| Cerrar sesiones de una cuenta | `DELETE /api/admin/users/[id]/sessions` | **SÍ** (cortar acceso = acción sensible) | v5.3: step-up nuevo |
| Acreditar o rechazar depósito externo | `PATCH /api/admin/deposits/[id]` | **SÍ** (DINERO: abona por el libro o cierra el ticket) | v5.3: step-up nuevo |
| Configurar el número Yape/Plin de la recarga externa | `PATCH /api/admin/payments/yape` | **SÍ** (owner; el número dirige el dinero que envían los usuarios; vive en BD — DepositConfig —, el .env es solo respaldo) | v5.4: primer ítem que sale de la fase 2 |
| Ver la foto de un comprobante | `GET /api/admin/deposits/[id]/image` | NO (lectura de auditoría; solo owner/admin) | — |
| Listar cuentas / cola de depósitos | `GET /api/admin/users`, `GET /api/admin/deposits` | NO (lecturas con gate de rol) | — |
| Guardar credenciales de envío de email | `PATCH /api/admin/email` | **FASE 2** (owner; el modal necesita su campo de código) | documentado |
| Crear/revocar claves de email para apps | `POST/DELETE /api/admin/email/keys` | **FASE 2** | documentado |
| Guardar credenciales de MercadoPago | `PATCH /api/admin/payments` | **FASE 2** (redirect de dinero si se secuestra; el número Yape/Plin YA salió de la fase 2 — ver arriba) | documentado |
| Crear/rotar claves de cobro | `POST/DELETE /api/admin/payments/keys` | **FASE 2** | documentado |
| Registrar/editar/revocar apps hermanas (OIDC) | `/api/admin/aplicaciones` | **FASE 2** (owner; identidad federada del grupo) | documentado |
| Enviar email manual como el grupo | `POST /api/admin/email/send` | **FASE 2** (reputación del dominio) | documentado |

La **fase 2** son las configuraciones de infraestructura (solo owner, uso
raro). El backend de step-up ya existe y es el mismo `verifyStepUp()`; falta
el campo de código en esos 5 modales — se añaden cuando toque, sin tocar la
política.

## Cómo funciona el step-up (implementación)

- **Fuente única**: `src/lib/stepup.ts` (`verifyStepUp`). Toda ruta sensible
  lo llama después de sus gates de rol y antes de aplicar el cambio.
- **Orden dentro de la ruta** (regla v5.4): gates de rol → validaciones de
  forma y unicidad (404/409) → **step-up** → escritura. Así un 409 de
  unicidad o un 404 NUNCA gasta un código de recuperación del actor (en el
  depósito, el pre-chequeo del ticket evita quemar el código en un 404/409
  evidente; la carrera entre dos staff la sigue resolviendo reviewDeposit).
- **Formato del código**: 6 dígitos → TOTP (ventana ±1 paso de 30 s, igual que
  el login). Otro formato → código de recuperación de UN uso (se gasta: sirve
  para el que perdió la app).
- **Sin 2FA activa, no se pide nada**: el alta es voluntaria. La recomendación
  (ver abajo) es que el staff la active; cuando la active, TODAS estas
  acciones le pedirán el código automáticamente, sin cambio de código.
- **Anti-replay**: el login consume el paso TOTP (`twoFactorLastPeriod`,
  estricto). El step-up NO consume el paso — puede convivir con el código que
  acaba de entrar al login en la misma ventana de 30 s. El riesgo residual
  (reusar un código observado para otra acción dentro del mismo medio minuto)
  se acepta y queda documentado frente al costo de bloquear al usuario
  legítimo a cada paso.
- **Errores**: sin código → 403 con el texto exacto de qué falta; código mal →
  403 «Código incorrecto». La UI muestra el campo SOLO cuando el actor tiene
  2FA (consulta `/api/auth/2fa/status` al abrir el formulario) — pero el
  servidor es quien decide: aunque la UI se engañe, el 403 corta.
- **Anti abuso**: cada ruta conserva su rate limit propio; el código vive en
  el mismo cuerpo validado por zod (campo opcional, cuerpo estricto).

## Recomendación de política

1. **Owner y admins deberían activar el 2FA hoy.** Son quienes tocan dinero
   (depósitos, saldos) e identidades (roles, contraseñas ajenas). Con la 2FA
   activada, todas las acciones «SÍ» de esta matriz les pedirán el código.
2. **Los usuarios avanzados que pongan correo de recuperación**: el correo se
   cambia con código ahora — la cuenta queda más difícil de secuestrar por el
   camino correo.
3. **Endurecimiento futuro (opcional)**: exigir 2FA AL staff para estas
   acciones aunque no la tenga activada (rechazar con «activa tu 2FA
   primero»). Hoy no se impone para no bloquear la operación mientras el staff
   se da de alta; el cambio es de una línea por ruta (`needsStepUp` → error).
4. **Fase 2**: los cinco modales de configuración de infraestructura (email,
   pagos, aplicaciones) con su campo de código.
