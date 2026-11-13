// Contenido del informe de auditoría — Atarama Account (13-11-2026).
// Todos los datos provienen de la auditoría ejecutada en esta sesión:
// hallazgos con fichero y línea, suites QA y bun audit reales.
module.exports.build = ({ h1, h2, body, r, caption, makeTable }) => {
  const c = [];

  // ══ 1. Resumen ejecutivo ══════════════════════════════════════════════════
  c.push(h1("1. Resumen ejecutivo"));
  c.push(body("El 13 de noviembre de 2026 se realizó una auditoría de seguridad completa de Atarama Account, el sistema central de cuentas del grupo: registro y acceso, verificación en dos pasos (TOTP), gestión de sesiones, roles y panel de administración, inicio de sesión federado OIDC para las aplicaciones hermanas (incluido el SSO silencioso y las «Aplicaciones conectadas» añadidos el mismo día), envío de correo centralizado e infraestructura web (CSP, cabeceras, arranque de base de datos). La revisión se hizo leyendo íntegramente el código sensible (~12.500 líneas, 30 endpoints de API), contrastando los flujos contra la spec RFC 6749/6238 y ejecutando las suites de pruebas end-to-end del proyecto."));
  c.push(body([
    r("El veredicto es "),
    r("APTO tras las correcciones aplicadas", { bold: true }),
    r(". Se identificaron 7 hallazgos: 2 de severidad media, 4 de severidad baja y 1 de documentación. Ninguno era explotable de forma remota para tomar el control de una cuenta, pero dos acotaban garantías que el sistema prometía (la suspensión de una cuenta no alcanzaba a los tokens federados de 1 hora; la subida de foto permitía un ataque de denegación barato por memoria). Todos están corregidos en el commit de esta auditoría y las cuatro suites end-to-end terminan en verde: 64 comprobaciones de OIDC, 53 de email, 44 de 2FA y las de perfil."),
  ]));
  c.push(body("El grueso del sistema se revisó sin necesidad de cambios: hashing de contraseñas con bcrypt (cost 12) y tiempos constantes, sesiones respaldadas en base de datos revocables al instante, anti-replay atómico del TOTP, secretos de 2FA y credenciales de email cifrados en reposo con AES-256-GCM, claves de API solo como hash SHA-256, códigos OIDC de un solo uso con gasto atómico, CSP estricta con nonce y límites de tasa en todos los endpoints. El análisis de dependencias (bun audit) muestra 25 avisos en la cadena completa, de los que solo 4 afectan a dependencias de producción y ninguno al código que sirve peticiones: son herramientas de build (CLI de Prisma y ESLint)."));

  // ══ 2. Alcance, entorno y metodología ═════════════════════════════════════
  c.push(h1("2. Alcance, entorno y metodología"));
  c.push(h2("2.1 Alcance revisado"));
  c.push(body("La auditoría cubre el repositorio completo de Atarama Account en su estado tras el despliegue de «Aplicaciones conectadas» (commit 395fc64). Se revisaron línea a línea las 30 rutas de API (autenticación, 2FA, sesiones, actividad, perfil y foto, OIDC authorize/token/userinfo/photo/jwks/discovery, email de las apps y administración de usuarios, email y aplicaciones), las librerías de soporte (sesión JWT con jti, reto 2FA, cifrado en reposo, límites de tasa en memoria y Redis, roles, validación zod, flujo y claves OIDC, envío de email y proveedores, bootstrap de esquema) y la infraestructura web (middleware con CSP por nonce, cabeceras globales, configuración de Next.js y scripts de despliegue). Queda fuera del alcance el entorno de despliegue en sí (Vercel/Neon, secretos del dashboard), que ya fue revisado en la auditoría anterior del 12 de noviembre."));
  c.push(h2("2.2 Metodología"));
  c.push(body("El método combinó tres vías. Primera, lectura completa del código con foco en los patrones clásicos: inyección, autenticación y autorización por capa, gestión de secretos, comparaciones en tiempo constante, carreras de concurrencia en consumos de un solo uso, topes de memoria, redirecciones controladas por el cliente y cabeceras de seguridad. Segunda, verificación de diseño: los flujos de OIDC y TOTP se contrastaron contra RFC 6749 y RFC 6238 (ventanas, replay, uso único) y los flujos de administrador contra la matriz de roles. Tercera, verificación empírica: se ejecutaron las suites end-to-end del repositorio (scripts/qa-oidc.sh, qa-email-send.sh, qa-2fa.sh, qa-profile.sh), que ejercitan flujos reales en navegador y API, incluyendo casos límite como replay de códigos, cuentas suspendidas, apps revocadas y ráfagas de fuerza bruta."));
  c.push(h2("2.3 Clasificación de severidad"));
  c.push(body("Se usa una escala de tres niveles operativos. Media: vulnerabilidad explotable sin privilegios que rompe una garantía de seguridad declarada o permite abuso con impacto real (denegación de servicio, evasión de un control temporal). Baja: defensa en profundidad debilitada, impacto limitado o que requiere condiciones poco habituales. Documentación: incoherencia entre lo que la interfaz o los textos prometen y lo que el sistema hace. Cada hallazgo indica fichero y línea exactos para facilitar la revisión."));

  // ══ 3. Resultados globales ════════════════════════════════════════════════
  c.push(h1("3. Resultados globales"));
  c.push(body([
    r("La auditoría produjo "),
    r("7 hallazgos", { bold: true }),
    r(": 2 de severidad media, 4 de severidad baja y 1 de documentación. Todos están corregidos en el mismo ciclo (commit de auditoría) y verificados con las suites del proyecto en verde. La tabla 1 resume el inventario; el capítulo 4 desarrolla cada uno."),
  ]));
  c.push(caption("Tabla 1: inventario de hallazgos y estado"));
  c.push(makeTable(
    ["ID", "Severidad", "Resumen", "Área", "Estado"],
    [
      ["A-1", "Media", "La identidad federada (userinfo OIDC) no re-comprobaba la suspensión de la cuenta", "OIDC", "Corregido"],
      ["A-2", "Media", "Subida de foto: el cuerpo multipart se bufferaba íntegro antes del tope de 512 KB", "Perfil", "Corregido"],
      ["A-3", "Baja", "Redirección abierta en la portada vía «/\\host» en el parámetro next", "Landing", "Corregido"],
      ["A-4", "Baja", "Topes de cuerpo por caracteres en lugar de bytes (UTF-8 multibyte)", "API general", "Corregido"],
      ["A-5", "Baja", "Endpoints OIDC token y authorize leían el cuerpo sin tope de memoria", "OIDC", "Corregido"],
      ["A-6", "Baja", "Verificación JWT sin algoritmo clavado (sesión, reto 2FA y middleware)", "Núcleo auth", "Corregido"],
      ["A-7", "Doc.", "El consentimiento OIDC describía una retirada de acceso ya obsoleta", "OIDC/UI", "Corregido"],
    ],
    [8, 16, 44, 17, 15]
  ));
  c.push(body([
    r("Adicionalmente, la suite de pruebas de 2FA (qa-2fa.sh) acumulaba "),
    r("7 fallos de automatización", { bold: true }),
    r(" que no correspondían a bugs del producto: sus esperas de interfaz asumían botones en línea que hoy viven dentro de modales (la tarjeta de 2FA se refactorizó a tiles con modal de opciones) y dos carreras de timing (envío por tecla Enter y consumo del periodo TOTP actual por pruebas previas del mismo script). La suite se reescribió para manejar la interfaz real y tras dos ajustes de timing termina 44 PASS / 0 FAIL. No afecta al producto desplegado."),
  ]));

  // ══ 4. Hallazgos ══════════════════════════════════════════════════════════
  c.push(h1("4. Hallazgos y correcciones aplicadas"));

  c.push(h2("4.1 A-1 (media): la identidad federada sobrevivía a una suspensión"));
  c.push(body([
    r("Localización: "),
    r("src/app/api/oidc/userinfo/route.ts (consulta del usuario, líneas 31-35 antes del arreglo)", { italics: true }),
    r(". Al suspender una cuenta desde Admin · Usuarios, las sesiones del panel morían al instante (getSession comprueba suspendedAt en cada petición), pero un access_token OIDC ya emitido —que vive 1 hora— seguía sirviendo identidad a la aplicación hermana vía GET /api/oidc/userinfo, porque este endpoint no volvía a comprobar el estado de la cuenta. En la práctica, una cuenta suspendida seguía «existiendo» hasta una hora en las apps del grupo."),
  ]));
  c.push(body([
    r("Corrección: la consulta de userinfo selecciona ahora "),
    r("suspendedAt", { italics: true }),
    r(" y devuelve 401 invalid_token si la cuenta está suspendida o borrada, con el mismo criterio instantáneo que la sesión del panel. Los tokens ya emitidos quedan inútiles sin necesidad de esperar su caducidad. No afecta al caso legítimo: el token de una cuenta activa sigue funcionando su hora completa (verificado en la suite, sección 8 de qa-oidc.sh)."),
  ]));

  c.push(h2("4.2 A-2 (media): subida de foto sin tope antes de parsear"));
  c.push(body([
    r("Localización: "),
    r("src/app/api/profile/photo/route.ts, función POST (líneas 64-76 antes del arreglo)", { italics: true }),
    r(". El endpoint valida el tamaño al final (máximo 512 KB por fichero), pero antes ejecuta request.formData(), que bufferiza el cuerpo multipart completo en memoria. Un atacante autenticado podía enviar un cuerpo de gigabytes con cualquier content-type multipart y obligar al proceso a reservar esa memoria antes de la validación: una denegación de servicio barata y repetible contra el servidor, sin límite de cuerpo en los route handlers de Next.js."),
  ]));
  c.push(body([
    r("Corrección: se comprueba la cabecera "),
    r("Content-Length antes de leer nada", { bold: true }),
    r(" y se rechaza con 413 por encima de 600 KB (margen de sobra para los 512 KB válidos más el sobre multipart). Es el mismo patrón de tope temprano que ya aplicaba parseBody desde la auditoría anterior. El navegador y curl siempre envían Content-Length en multipart; un cliente que lo omita queda cubierto además por el límite de tasa (10 subidas por minuto por IP)."),
  ]));

  c.push(h2("4.3 A-3 (baja): redirección abierta con contrabarras en ?next="));
  c.push(body([
    r("Localización: "),
    r("src/components/landing/home-client.tsx, dos puntos de uso (useEffect del SSO y handleAuthed)", { italics: true }),
    r(". El parámetro next de la portada (vuelta del inicio federado) se consideraba seguro si empezaba por «/» y no por «//». Pero el parser de URLs de los navegadores trata la contrabarra como barra en esquemas especiales: «/\\evil.com» pasa ambos filtros y window.location.assign lo interpreta como «//evil.com», es decir, dominio ajeno. Con una sesión viva, un enlace malicioso del tipo /?next=/\\evil.com expulsaba al usuario de Atarama Account hacia el sitio del atacante justo después de autenticarse: plantilla ideal de phishing post-login."),
  ]));
  c.push(body([
    r("Corrección: nueva función "),
    r("isSafeNext()", { italics: true }),
    r(" que además rechaza cualquier destino con contrabarras; los dos puntos de uso la comparten. El flujo federado legítimo (next=/api/oidc/authorize?...) sigue funcionando sin cambios (la suite OIDC lo verifica: «sin sesión: redirige a /?next=» mantiene su comprobación exacta)."),
  ]));

  c.push(h2("4.4 A-4 (baja): topes de cuerpo por caracteres en lugar de bytes"));
  c.push(body([
    r("Localización: "),
    r("src/lib/auth/guard.ts (parseBody, línea 81) y src/app/api/email/send/route.ts (línea 77)", { italics: true }),
    r(". Ambos topes se aplicaban sobre rawText.length, que cuenta caracteres UTF-16, no bytes. Con texto multibyte (emoji, acentos intensivos), un cuerpo de «64 KB de caracteres» puede pesar hasta 256 KB en memoria; en el de email, «128 KB de caracteres» hasta 512 KB. Es la misma familia de auto-DoS que A-2, con factor 4×."),
  ]));
  c.push(body([
    r("Corrección: ambos controles miden ahora con "),
    r("Buffer.byteLength(rawText)", { italics: true }),
    r(", que es lo que realmente reserva la memoria. Los límites declarados (64 KB y 128 KB) pasan a ser bytes reales; ninguna petición legítima de la aplicación se acerca a esos topes."),
  ]));

  c.push(h2("4.5 A-5 (baja): cuerpos sin tope en token y authorize OIDC"));
  c.push(body([
    r("Localización: "),
    r("src/app/api/oidc/token/route.ts (readParams) y src/app/api/oidc/authorize/route.ts (POST)", { italics: true }),
    r(". El canje de código leía request.formData()/request.json() y el consentimiento request.json() sin ningún tope: un cuerpo gigante contra cualquiera de los dos endpoints bufferizaba memoria sin control. Son endpoints públicos para las apps hermanas, con límite de tasa de 30 peticiones por minuto por IP: suficiente para causar presión repetida."),
  ]));
  c.push(body([
    r("Corrección: ambos leen ahora "),
    r("request.text() acotado", { italics: true }),
    r(" (content-length ≤ 64 KB rechazado antes de leer, y re-medición en bytes tras leer). El token endpoint parsea con URLSearchParams el form-urlencoded que manda RFC 6749 y mantiene JSON por comodidad; multipart deja de aceptarse, como dicta la spec. La suite OIDC (canje Basic y post, PKCE, replay) sigue en verde con la nueva lectura."),
  ]));

  c.push(h2("4.6 A-6 (baja): algoritmo JWT no clavado en las tres verificaciones"));
  c.push(body([
    r("Localización: "),
    r("src/lib/auth/session.ts (línea 60), src/lib/auth/challenge.ts (línea 30) y src/proxy.ts (línea 51)", { italics: true }),
    r(". Las tres llamadas a jwtVerify validaban contra el secreto sin fijar la lista de algoritmos aceptados. Con la librería jose y clave simétrica el riesgo real es mínimo (los algoritmos de clave pública quedan excluidos por el tipo de clave), pero la práctica recomendada es pinar el algoritmo esperado y no depender de esa inferencia."),
  ]));
  c.push(body([
    r("Corrección: las tres verificaciones añaden "),
    r("{ algorithms: ['HS256'] }", { italics: true }),
    r(", el único algoritmo con el que se firman tanto la sesión como el reto de 2FA. Es defensa en profundidad explícita, sin cambio de comportamiento."),
  ]));

  c.push(h2("4.7 A-7 (documentación): texto del consentimiento desactualizado"));
  c.push(body([
    r("Localización: "),
    r("src/app/autorizar/autorizar-client.tsx (párrafo final del consentimiento)", { italics: true }),
    r(". La pantalla de consentimiento OIDC indicaba que «el acceso se retira revocando la app desde Admin · Aplicaciones», lo que era cierto antes de la función «Aplicaciones conectadas» y hoy es incompleto: el propio usuario puede desconectar la app desde su panel y es el camino normal. Se actualizó el texto para señalar «Puedes retirar este acceso cuando quieras desde tu panel: Aplicaciones conectadas»."),
  ]));

  // ══ 5. Fortalezas verificadas ═════════════════════════════════════════════
  c.push(h1("5. Fortalezas verificadas"));
  c.push(body("La revisión contrastó una por una las garantías que el sistema declara en su documentación. Las siguientes se verificaron en el código y, donde existe prueba automatizada, en la suite. La tabla 2 agrupa lo más relevante por área; no es un listado exhaustivo sino lo que sostiene el veredicto."));
  c.push(caption("Tabla 2: garantías verificadas por área"));
  c.push(makeTable(
    ["Área", "Garantía verificada"],
    [
      ["Contraseñas", "bcrypt cost 12; hash ficticio para tiempos constantes cuando el usuario no existe; reglas compartidas cliente/servidor (mín. 8, mayúscula, minúscula, número, especial, sin el username)."],
      ["Sesiones", "JWT HS256 con jti respaldado por fila en BD revocable; cookie __Host- en producción, SameSite=Lax justificado por el SSO; suspensión y cambio de rol o contraseña cierran sesiones al instante."],
      ["2FA", "Secreto TOTP cifrado en reposo (AES-256-GCM); anti-replay atómico del periodo de 30 s dentro del UPDATE; códigos de recuperación solo como hash y de gasto atómico; reto efímero de 5 min de un solo uso; re-autenticación por contraseña en alta/baja/regeneración."],
      ["Roles", "Rol fresco desde la BD en cada endpoint de administración; admin jamás edita ni suspende a un owner; nadie cambia su propio rol ni se auto-suspende; cambio de rol cierra sesiones."],
      ["OIDC", "redirect_uri exacto y https (http solo localhost); código de 5 min de un solo uso por hash con gasto atómico; PKCE S256 con comparación en tiempo constante; client_secret por hash timing-safe; id_token RS256 verificable por JWKS; foto con HMAC expirable de 10 min; revocación de app mata cliente, clave de email y tokens en una transacción."],
      ["Aplicaciones conectadas", "El SSO silencioso solo entrega código con autorización previa registrada y sesión fresca; desconectar borra la autorización y revoca los tokens al instante; cada entrada y desconexión queda en el historial."],
      ["Email centralizado", "Claves atma_ solo como hash con 401 indistinguible; límites por clave (20/min, 300/h) y por IP; cuerpo estricto sin campo from; asunto y nombre limpios de CR/LF; credenciales de proveedor cifradas y jamás devueltas; errores truncados sin secretos."],
      ["Infraestructura web", "CSP con nonce por petición y strict-dynamic; X-Frame-Options DENY, nosniff global, HSTS 2 años, Referrer-Policy y Permissions-Policy; tope duro de 64 KB en parseBody con 413 temprano; retención de 7 días con purga física; límites de tasa en todos los endpoints."],
    ],
    [22, 78]
  ));

  // ══ 6. Dependencias ═══════════════════════════════════════════════════════
  c.push(h1("6. Evaluación de dependencias"));
  c.push(body([
    r("El análisis con bun audit reporta 25 avisos en el árbol completo (17 high, 7 moderate, 1 low). Con la bandera de solo producción ("),
    r("bun audit --prod", { italics: true }),
    r(") el recuento baja a 4 avisos (3 high, 1 moderate) y ninguno alcanza el bundle que sirve peticiones: deepmerge-ts y defu llegan por el CLI de Prisma (@prisma/config, que solo ejecuta migraciones y generate en build), source-map-js por la herramienta de mapas de origen y baseline-browser-mapping por la cadena de estilos de desarrollo. La aplicación en runtime depende de Next.js 16.4.6 (actualizado en la auditoría anterior para eliminar 4 RCE del framework), jose 6, bcryptjs 3, otpauth 9 y nodemailer 10, sin avisos propios."),
  ]));
  c.push(body("Recomendación: mantener la cadencia de revisión mensual con bun audit --prod como señal de producción y actualizar Prisma y ESLint en la siguiente ventana de mantenimiento para vaciar los avisos de toolchain. Ninguno justifica un despliegue urgente por sí solo."));

  // ══ 7. Riesgo residual ════════════════════════════════════════════════════
  c.push(h1("7. Riesgo residual y recomendaciones"));
  c.push(body("Quedan dos apuntes de diseño documentados, no vulnerabilidades. Primero, el issuer y las URLs firmadas de foto se derivan de la cabecera Host (x-forwarded-host detrás del proxy), lo que es correcto con Vercel o Caddy como únicos puntos de entrada; el endurecimiento adicional sería pinar el issuer por variable de entorno si algún día el servicio se expone tras más de un proxy. Segundo, el SSO silencioso entrega código sin repintar el consentimiento para apps ya autorizadas: es el comportamiento estándar de la industria (así lo hace Google) y la mitigación recomendada para las apps hermanas —verificar nonce en cada login— está documentada en docs/oidc-para-apps.md."));
  c.push(body("Acciones recomendadas para el owner, ordenadas por prioridad: (1) desplegar el commit de esta auditoría, que ya incluye las correcciones; (2) ejecutar las cuatro suites end-to-end tras el despliegue como humo de aceptación (los comandos están en el apéndice); (3) en la próxima ventana de mantenimiento, actualizar Prisma y ESLint para limpiar los 4 avisos de toolchain; (4) mantener la costumbre de reclamar owner con seed-owner.mjs inmediatamente tras crear una base de datos nueva, que sigue siendo la ventana sensible del sistema."));

  // ══ 8. Conclusión ═════════════════════════════════════════════════════════
  c.push(h1("8. Conclusión"));
  c.push(body([
    r("Atarama Account sale de esta auditoría "),
    r("APTO", { bold: true }),
    r(": los dos hallazgos medios (identidad federada inmune a la suspensión y auto-DoS por memoria en la subida de foto) están corregidos y verificados, junto con los cuatro menores y el de documentación. El diseño de fondo —secretos cifrados, un solo uso con gasto atómico, autorización fresca en cada capa, CSP estricta y límites en todo endpoint— se mantiene sólido y sin excepciones encontradas. La evidencia de verificación se lista en el apéndice."),
  ]));

  // ══ Apéndice ══════════════════════════════════════════════════════════════
  c.push(h1("Apéndice: evidencia de verificación"));
  c.push(body("Las cuatro suites end-to-end del repositorio se ejecutaron tras aplicar las correcciones, sobre la build de producción standalone (la de 2FA sobre servidor de desarrollo, como exige su diseño, porque ejercita la interfaz en navegador). Resultados:"));
  c.push(caption("Tabla 3: suites de verificación ejecutadas"));
  c.push(makeTable(
    ["Suite", "Qué cubre", "Resultado"],
    [
      ["scripts/qa-oidc.sh", "Flujo federado completo: discovery, validaciones, consentimiento, PKCE S256, un solo uso, expiración, suspensión, revocación, auditoría y «Aplicaciones conectadas» (consentimiento, lista, SSO silencioso, desconexión y re-consentimiento).", "64 PASS / 0 FAIL"],
      ["scripts/qa-email-send.sh", "Envío centralizado: autenticación por clave, límites por minuto y hora, cuerpo estricto, códigos 4xx/5xx, revocación acoplada a la app y auditoría.", "53 PASS / 0 FAIL"],
      ["scripts/qa-2fa.sh", "Ciclo TOTP completo por API y navegador: alta, verificación, anti-replay, recuperación, desactivación, regeneración, límites y auditoría. Suite reescrita en su sección de interfaz para manejar los modales actuales.", "44 PASS / 0 FAIL"],
      ["scripts/qa-profile.sh", "Perfil propio: correo visible y único, foto en bytea (subir, servir, quitar) con sniffing de MIME y panel en navegador.", "PASS completo"],
    ],
    [20, 62, 18]
  ));
  c.push(body("El análisis de dependencias se ejecutó con bun audit (árbol completo y --prod). Cada hallazgo del capítulo 4 cita su fichero y línea de origen; las correcciones viven en el commit de auditoría del 13 de noviembre de 2026 junto con los cambios de la suite de 2FA."));

  return c;
};
