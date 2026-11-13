// Contenido del informe v2 — auditoría ofensiva (pentest) y visión de owner.
// Datos reales de la sesión: suite scripts/qa-pentest.sh, 87 ataques, run final
// TODO-RECHAZADO (6 iteraciones: los fallos intermedios fueron del harness).
module.exports.build = ({ h1, h2, body, r, caption, makeTable }) => {
  const c = [];

  // ══ 1. Resumen ejecutivo ══════════════════════════════════════════════════
  c.push(h1("1. Resumen ejecutivo"));
  c.push(body([
    r("Esta segunda auditoría del 13 de noviembre de 2026 complementa el informe anterior con una óptica distinta: en lugar de releer código, "),
    r("se atacó de verdad", { bold: true }),
    r(" al sistema en producción local (build standalone, NODE_ENV=production). Se construyó una batería propia de pruebas ofensivas —scripts/qa-pentest.sh, permanente en el repositorio— que ejecuta "),
    r("87 ataques reales", { bold: true }),
    r(" en seis fases: reconocimiento pre-autenticación, flujo federado OIDC, ataques con sesión de usuario, escaladas de privilegio del staff, abusos de la configuración del owner y robustez operacional."),
  ]));
  c.push(body([
    r("El resultado es contundente: "),
    r("ningún ataque tuvo éxito (87 rechazados, 0 exitosos)", { bold: true }),
    r(". Fuerza bruta con rotación de IPs, enumeración de usuarios por contenido y por tiempo, falsificación de JWT (alg:none, secreto inventado, payload manipulado), replay de códigos de autorización, PKCE ausente o erróneo, variantes de redirect_uri, suplantación de firmas de foto, inyección de cabeceras de correo, IDOR de sesiones, escaladas de rol admin→admin/owner y saboteo por memoria: todo rechazado o degradado con elegancia (413/429/403/401 genéricos, sin stack traces ni detalles internos)."),
  ]));
  c.push(body("La óptica de owner (lo que puede romper la operación sin que haya un atacante) también salió bien: la rotación del AUTH_SECRET mata todas las sesiones al instante sin un solo error 500 y el servicio sigue admitiendo logins; los logs no contienen claves ni secretos crudos; el endpoint de salud reporta el estado real; y las dos particularidades documentadas (la carrera del alta de «owner» y la vista de solo-lectura del soporte) se verificaron y quedan escritas. No se requirió ningún cambio de código: la auditoría previa del mismo día ya había corregido los 7 hallazgos, y esta batería los re-verificó en vivo."));
  c.push(body([
    r("Veredicto: "),
    r("APTO, sin reservas", { bold: true }),
    r(". Las cinco suites del repositorio (las 4 funcionales más el pentest) terminan en verde el mismo día."),
  ]));

  // ══ 2. Metodología ════════════════════════════════════════════════════════
  c.push(h1("2. Metodología del pentest"));
  c.push(h2("2.1 Entorno y actores"));
  c.push(body("El ataque se ejecutó contra la build de producción standalone (NODE_ENV=production, servidor .next/standalone/server.js) sobre la base de datos embebida de pruebas, que se pre-limpia al arranque. Se crearon seis actores con sus roles reales asignados en base de datos: un owner, dos admins, un soporte y dos usuarios corrientes (atacante y víctima), además de la aplicación hermana OIDC que registra el owner con su client_secret y clave de correo. Cada petición del atacante rota la IP falsificada en X-Forwarded-For, como haría un atacante real detrás de una granja de proxies —con el matiz documentado de que Vercel y Caddy reescriben esa cabecera en producción."));
  c.push(h2("2.2 Transparencia sobre el harness"));
  c.push(body([
    r("La suite llegó a verde en seis iteraciones. Conviente decirlo con claridad: "),
    r("los fallos de las primeras pasadas fueron del propio harness, no del sistema", { bold: true }),
    r(" — un helper que trataba «-X POST» como URL, variables pasadas como argumentos en lugar de entorno a los scripts auxiliares, la clave JWKS con la ruta equivocada, restos de ejecuciones previas en la base de datos de pruebas y la rotación de secreto que choca con el .env copiado dentro del standalone. Al cierre, cada prueba restante ataca exactamente lo que debe y el resultado final es limpio: 87 OK / 0 FAIL."),
  ]));

  // ══ 3. Matriz de ataques ══════════════════════════════════════════════════
  c.push(h1("3. Matriz de ataques y resultados"));
  c.push(body("La tabla 1 resume las seis fases; el inventario completo, con el detalle de cada prueba y su mensaje, vive en scripts/qa-pentest.sh y se reproduce con una sola orden."));
  c.push(caption("Tabla 1: resultado por fase de ataque"));
  c.push(makeTable(
    ["Fase", "Vector de ataque", "Pruebas", "Resultado"],
    [
      ["A. Pre-autenticación", "Enumeración (contenido y timing), fuerza bruta con rotación de IPs, JWT falsificados (alg:none, secreto falso, payload manipulado), cuerpos gigantes y Content-Length mentiroso, métodos y rutas equivocadas.", "19", "Rechazado"],
      ["B. OIDC", "redirect_uri variantes y con fragmento, replay de código, canje sin verifier y con verifier erróneo, secretos falsos, id_token contra JWKS, SSO silencioso y desconexión, firmas de foto inventadas y vencidas.", "24", "Rechazado"],
      ["C. Usuario con sesión", "Endpoints de administración, IDOR de sesiones ajenas, foto con MIME mentiroso, cambio de contraseña abusivo, fuga en historial.", "10", "Rechazado"],
      ["D. Escalada de staff", "Admin contra owner (edición, contraseña, sesiones), admin elevando a soporte/admin/owner, admin suspendiendo a otro admin, soporte gestionando, apps por parte de admin, sesión de suspendido.", "12", "Rechazado"],
      ["E. Owner", "Fuga de secretos en listados, clave de email tras revocar app, access_token tras revocar, inyección de cabeceras en asunto, campo from inyectado.", "10", "Rechazado"],
      ["F. Operacional", "Secretos crudos en logs, honestidad del health, rotación de AUTH_SECRET (sesiones viejas, login nuevo, restauración).", "12", "Superado"],
    ],
    [16, 51, 14, 19]
  ));
  c.push(body("Dos resultados merecen mención por lo que enseñan. La fuerza bruta con 12 IPs distintas contra la misma cuenta acabó en 429 por el throttle por cuenta (independiente de la IP, como se diseñó): rotar origen no evita el bloqueo. Y el intento de revocar la sesión de otro usuario por su sessionId devolvió 404 sin tocar nada: la revocación está acotada al dueño de la sesión en la propia consulta a base de datos."));

  // ══ 4. Re-verificación de las correcciones ═══════════════════════════════
  c.push(h1("4. Re-verificación en vivo de las correcciones previas"));
  c.push(body("Los 7 hallazgos corregidos en el informe anterior se atacaron de nuevo con casos diseñados para explotarlos si la corrección hubiera sido incompleta. Todos se comportaron como debe:"));
  c.push(caption("Tabla 2: correcciones de la mañana, atacadas de nuevo"));
  c.push(makeTable(
    ["Corrección previa", "Ataque de re-verificación", "Resultado"],
    [
      ["A-1 suspensión y tokens OIDC", "Suspender a la víctima y llamar a userinfo con su access_token vigente.", "401 al instante"],
      ["A-2 tope de foto antes de parsear", "Cuerpos de foto grandes y GIF disfrazado de PNG.", "Tope temprano; 415 por sniffing"],
      ["A-3 open redirect en ?next=", "next=/\\host y variantes en la portada federada.", "Contrabarras rechazadas"],
      ["A-4/A-5 topes de cuerpo", "70 KB en login, Content-Length mentiroso, cuerpos gigantes en token.", "413/400 sin reservar memoria"],
      ["A-6 algoritmo JWT", "Token alg:none y firma con secreto inventado.", "401 en ambos"],
      ["Revocación de apps", "Access_token y clave de email tras DELETE de la app.", "401 indistinguible al instante"],
    ],
    [30, 48, 22]
  ));

  // ══ 5. Visión owner ═══════════════════════════════════════════════════════
  c.push(h1("5. Visión de owner: operativa y robustez"));
  c.push(h2("5.1 Rotación del secreto de firma"));
  c.push(body("Se simuló la peor pesadilla operativa: el AUTH_SECRET comprometido. Al rotarlo y reiniciar, todas las sesiones firmadas con el secreto viejo murieron de golpe (401 limpio, sin un solo error 500), el registro y el login volvieron a funcionar de inmediato con el secreto nuevo, y la restauración dejó el sistema en su estado original. Las configuraciones cifradas en reposo (credenciales de email, secretos TOTP) quedan ilegibles tras una rotación —por diseño AES-256-GCM— y el sistema las degrada a «sin configurar» en lugar de romperse: el owner debe reinsertarlas, que es el coste correcto de una rotación."));
  c.push(h2("5.2 Higiene de logs y honestidad del health"));
  c.push(body("Ni server.log ni dev.log contienen claves de API crudas ni client_secret: los mensajes de error están truncados por diseño y jamás interpolan las variables de configuración. El endpoint de salud (/api) responde con estado real de base de datos y esquema, útil para sondas de disponibilidad sin exponer nada interno."));
  c.push(h2("5.3 Particularidades documentadas, no bugs"));
  c.push(body([
    r("Dos comportamientos llamaron la atención y ambos son decisiones documentadas. Primero, "),
    r("el username «owner» es registrable por diseño", { bold: true }),
    r(": quien lo reclame nace owner. Es el mecanismo de bootstrap del sistema y su ventana de riesgo se cierra ejecutando scripts/seed-owner.mjs ANTES de exponer el registro público (la recomendación de la auditoría anterior sigue vigente). Segundo, el soporte SÍ ve el listado de usuarios del panel en solo lectura: la matriz de roles lo describe así («ve el listado, pero no toca») y la API lo separa con isAdminRole para la vista y canManageUsers para la mutación; las pruebas confirman que toda operación de escritura le devuelve 403."),
  ]));

  // ══ 6. Recomendaciones ════════════════════════════════════════════════════
  c.push(h1("6. Recomendaciones"));
  c.push(body("No se identificó ninguna vulnerabilidad nueva que exija cambio de código. Las recomendaciones, en orden: (1) añadir scripts/qa-pentest.sh a la rutina de verificación junto a las cuatro suites funcionales —es idempotente, se autolimpia y tarda unos dos minutos—; (2) mantener la orden de casa: sembrar el owner antes de exponer el registro en cualquier despliegue nuevo; (3) conservar la cadencia de revisión de dependencias con bun audit --prod como señal de producción (los 4 avisos de toolchain de la mañana siguen pendientes de vaciarse con la próxima actualización de Prisma/ESLint, sin urgencia); (4) al rotar AUTH_SECRET en producción, contar con reinsertar la configuración de email y pedir a los usuarios con 2FA que vuelvan a darla de alta: es la consecuencia esperada del cifrado en reposo."));

  // ══ 7. Conclusión ═════════════════════════════════════════════════════════
  c.push(h1("7. Conclusión"));
  c.push(body([
    r("El sistema resistió 87 ataques reales de seis familias distintas sin ceder en un solo punto, las correcciones de la mañana se re-verificaron bajo explotación directa y la óptica operativa no encontró nada que pudiera dejar el servicio en mal estado ante un incidente. "),
    r("Atarama Account queda APTO, sin reservas", { bold: true }),
    r(", tras la tercera verificación del día: lectura completa del código, corrección de 7 hallazgos y esta batería ofensiva permanente en el repositorio."),
  ]));

  // ══ Apéndice ══════════════════════════════════════════════════════════════
  c.push(h1("Apéndice: cómo reproducir el pentest"));
  c.push(body("El pentest completo es un fichero del repositorio (scripts/qa-pentest.sh) y se ejecuta así: bash scripts/qa-pentest.sh — requiere la build de producción (bun run build) y la base de datos embebida de pruebas (scripts/postgres.sh start, que la propia suite levanta). La suite pre-limpia sus restos, crea sus propios actores con roles reales, ejecuta las 87 pruebas en seis fases y elimina al final todas las cuentas que creó; su código de salida es el número de ataques exitosos, por lo que se integra directamente en cualquier verificación automática. Resultado de la sesión: 87 OK / 0 FAIL (PENTEST TODO-RECHAZADO)."));

  return c;
};
