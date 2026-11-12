// Generador principal de la Guía de integración del correo centralizado.
// Contenido en español; consume scripts/guia-email-lib.js (receta R2, CM-2).
const {
  Document, Packer, Paragraph, TextRun, TableOfContents, SectionType, NumberFormat,
  AlignmentType, Header, buildCoverR2, h1, h2, para, codeBlock, dataTable, pageFooter,
  pgSize, pgMargin, P, fs,
} = require("./guia-email-lib.js");

// ── Portada (R2 + CM-2) ──────────────────────────────────────────────────────
const cover = buildCoverR2({
  title: "Correo centralizado",
  subtitle: "Guía de integración del servicio de email para las apps de Atarama Group",
  englishLabel: "EMAIL INTEGRATION GUIDE",
  metaLines: [
    "Servicio: Atarama Account",
    "Dirigida a: equipos de desarrollo de las apps del grupo",
    "Versión 1.0 · 12 de noviembre de 2026",
  ],
  footerRight: "Atarama Group · Documento interno de integración",
  palette: P,
});

// ── Índice (sección propia, numeración romana) ───────────────────────────────
const tocChildren = [
  new Paragraph({
    alignment: AlignmentType.CENTER,
    spacing: { before: 480, after: 360 },
    children: [new TextRun({ text: "Índice", bold: true, size: 32, color: P.primary,
      font: { ascii: "Times New Roman", eastAsia: "Times New Roman" } })],
  }),
  new TableOfContents("Índice", { hyperlink: true, headingStyleRange: "1-2" }),
  new Paragraph({
    spacing: { before: 200 },
    children: [new TextRun({
      text: "Nota: este índice se genera mediante códigos de campo. Para actualizar los números de página tras editar el documento, haga clic derecho sobre el índice y elija «Actualizar campos».",
      italics: true, size: 18, color: "888888",
      font: { ascii: "Times New Roman" },
    })],
  }),
];

// ── Cuerpo ───────────────────────────────────────────────────────────────────
const body = [];

// 1. Resumen ejecutivo
body.push(h1("1. Resumen ejecutivo"));
body.push(para("Atarama Account es el servicio de correo de todo Atarama Group: envía los mensajes de las demás apps del grupo a través de un único proveedor, configurado y custodiado por el equipo del servicio. Ninguna app hermana necesita contratar Resend, Brevo ni un servidor SMTP propio, ni guardar credenciales de correo en su código: pide una clave de envío, la guarda como un secreto más de su backend y llama a un único endpoint HTTP con un cuerpo JSON."));
body.push(para([
  "La integración completa se reduce a tres pasos: solicitar la clave al equipo de Atarama Account, almacenarla de forma segura en el backend de la app y enviar mensajes con ",
  { t: "POST /api/email/send", code: true },
  " autenticando con la cabecera ",
  { t: "Authorization: Bearer atma_…", code: true },
  ". El remitente que verán los destinatarios es siempre el del grupo; la app solo decide destinatarios, asunto y contenido.",
]));
body.push(para("El servicio aplica límites por clave (20 envíos por minuto y 300 por hora), valida estrictamente cada petición y registra cada envío en el historial de actividad del sistema. Esta guía describe el endpoint, sus reglas, los códigos de respuesta, la política de reintentos recomendada y las obligaciones de seguridad de cada app. Si tras leerla queda alguna duda, el canal de soporte es el equipo propietario de Atarama Account."));

// 2. Cómo funciona el servicio
body.push(h1("2. Cómo funciona el servicio"));
body.push(h2("2.1 El modelo: un solo mailer para el grupo"));
body.push(para([
  "Cuando una app del grupo necesita enviar un correo (una verificación de registro, un aviso, un recibo), su backend construye un JSON y lo envía al endpoint de Atarama Account. Este comprueba la clave, valida el contenido, aplica los límites y entrega el mensaje al proveedor de correo que esté activo en ese momento (Resend, Brevo o un servidor SMTP genérico). El proveedor devuelve un identificador de mensaje y el endpoint responde a la app con ",
  { t: "ok: true", code: true },
  " y ese identificador.",
]));
body.push(para("La app nunca sabe (ni necesita saber) qué proveedor se usa: el equipo del servicio puede migrar de Resend a Brevo, o a un SMTP propio, sin cambiar nada en las apps integradas. El remitente visible también es común y lo define la configuración del servicio, lo que protege la reputación de los dominios del grupo y evita que cada app disperse su deliverability. Esa misma centralización es lo que hace innecesario configurar email en cada proyecto nuevo: dar de alta una app es generarle una clave, nada más."));
body.push(h2("2.2 Piezas del sistema"));
body.push(para("La tabla siguiente resume las piezas que participan en un envío y quién es responsable de cada una. Como regla general, la app solo controla su propia clave y el contenido del mensaje; todo lo demás vive en Atarama Account.", { keepNext: true }));
body.push(...dataTable("Tabla 1: piezas del sistema de correo centralizado",
  ["Pieza", "Qué hace", "Quién la gestiona"],
  [24, 46, 30],
  [
    ["Clave de envío (atma_…)", "Identifica a la app ante el endpoint y le da acceso al envío.", "La pide el equipo de la app; la crea y revoca el staff de Atarama Account (owner/admin)."],
    ["Endpoint /api/email/send", "Recibe el JSON de envío, autentica, valida, limita y envía.", "Atarama Account. Las apps solo lo consumen."],
    ["Proveedor de correo", "Entrega realmente el mensaje (Resend, Brevo o SMTP).", "Configurado en Admin · Email por el staff del servicio; transparente para las apps."],
    ["Remitente visible", "Dirección y nombre que ven los destinatarios.", "Fijo por configuración; las apps no pueden cambiarlo."],
    ["Historial de actividad", "Registro de cada envío con la clave que lo pidió.", "Atarama Account; retención de 7 días."],
  ]));
body.push(h2("2.3 Qué no ofrece esta fase"));
body.push(para("El servicio está pensado para correo transaccional y de notificación de las apps: mensajes que un usuario concreto necesita recibir. No es una herramienta de marketing masivo ni de listas de distribución: los límites por clave y la filosofía del canal lo desaconsejan expresamente. Tampoco acepta adjuntos, ni remitentes alternativos, ni copias ocultas en esta fase; si un proyecto necesita algo de eso, debe plantearlo al equipo del servicio antes de integrar. La federación de identidades entre apps mediante OIDC está prevista como trabajo futuro, pero no forma parte del sistema actual: la clave de envío solo sirve para enviar correo, no para autenticar usuarios de una app contra Atarama Account."));

// 3. Alta y custodia de la clave
body.push(h1("3. Alta y custodia de la clave de envío"));
body.push(h2("3.1 Solicitar la clave"));
body.push(para("El responsable técnico de la app solicita una clave al equipo de Atarama Account indicando un nombre identificativo (por ejemplo «Tienda Web», «CRM Interno» o «Foro Comunidad»). El nombre debe describir la app porque es lo que aparecerá en el panel y en los registros de actividad; evite nombres genéricos como «pruebas» o «temporal». Quien la crea es siempre el staff del servicio (rol owner o admin) desde la sección Admin · Email, bloque «Aplicaciones del grupo»; una app no puede crearse claves a sí misma."));
body.push(h2("3.2 Formato y visualización única"));
body.push(para([
  "La clave tiene el formato ",
  { t: "atma_", code: true },
  " seguido de 43 caracteres aleatorios (256 bits de entropía en Base64 sin relleno). Se muestra en pantalla una única vez, en el momento de su creación, junto a un botón de copiar; después solo queda visible un prefijo truncado que sirve para reconocerla. En la base de datos no se guarda la clave, sino su hash SHA-256, por lo que si el equipo creador no la copió en ese instante, la clave se pierde y no hay forma de recuperarla: el procedimiento correcto es revocarla y generar una nueva.",
]));
body.push(h2("3.3 Dónde guardarla"));
body.push(para([
  "La clave es un secreto de backend y debe tratarse como una credencial de base de datos: en una variable de entorno (",
  { t: "ATARAMA_EMAIL_API_KEY", code: true },
  " o el nombre que la convención de la app prefiera), en un gestor de secretos o en el almacén cifrado que la app ya use. Debe existir exactamente una copia operativa: la del sistema de secretos de la app. No va nunca en el código fuente, en ficheros de configuración versionados, en tickets, en chats ni en documentación compartida.",
]));
body.push(h2("3.4 Revocación y rotación"));
body.push(para("Las claves no caducan solas: valen hasta que el staff las revoca. Revocar surte efecto de inmediato; a partir de ese momento el endpoint responde 401 a esa clave con el mismo mensaje genérico que usaría para una clave inexistente, sin revelar su estado. La rotación recomendada es crear una clave nueva, actualizar la app y revocar la antigua. El panel muestra la fecha del último uso de cada clave, de modo que el equipo del servicio puede detectar claves que ya nadie utiliza y proponer su retirada; una clave sin uso durante meses es superficie de ataque gratis."));

// 4. Referencia del endpoint
body.push(h1("4. Referencia del endpoint de envío"));
body.push(h2("4.1 Petición"));
body.push(para([
  "Todas las peticiones son ",
  { t: "POST", code: true },
  " de tipo ",
  { t: "application/json", code: true },
  " contra el dominio de Atarama Account (sustituya ",
  { t: "【dominio-de-atarama-account】", code: true },
  " por el dominio real en producción; es el mismo dominio del panel):",
], { keepNext: true }));
body.push(...codeBlock([
  "POST https://【dominio-de-atarama-account】/api/email/send",
  "Authorization: Bearer atma_xxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxxx",
  "Content-Type: application/json",
]));
body.push(para([
  "El esquema de autenticación es el estándar Bearer (RFC 7235). Aunque el servidor acepta el esquema en mayúsculas o minúsculas, envíelo siempre como ",
  { t: "Bearer", code: true },
  " con la clave pegada tras un espacio. No se requiere ninguna otra cabecera; si la app añade User-Agent propio, se registra con fines de diagnóstico.",
]));
body.push(h2("4.2 Campos del cuerpo JSON"));
body.push(para("El cuerpo admite exactamente los campos de la tabla siguiente; cualquier campo adicional (por ejemplo un from) hace que la petición se rechace con 400. Esta severidad es deliberada: impide que una app intente suplantar al remitente del grupo o envíe parámetros no auditados.", { keepNext: true }));
body.push(...dataTable("Tabla 2: campos admitidos en el cuerpo JSON",
  ["Campo", "Tipo", "Obligatorio", "Límite", "Descripción"],
  [14, 20, 13, 15, 38],
  [
    ["to", "string o array de strings", "Sí", "1 correo, o hasta 25; cada uno ≤ 254 caracteres", "Destinatario o lista de destinatarios. Cada dirección debe tener formato de email válido."],
    ["subject", "string", "Sí", "1–200 caracteres", "Asunto del mensaje. Los saltos de línea se eliminan; un asunto de espacios en blanco se rechaza."],
    ["text", "string", "Uno de los dos", "≤ 20.000 caracteres", "Cuerpo en texto plano. Si solo se envía text, el mensaje sale como texto plano."],
    ["html", "string", "Uno de los dos", "≤ 60.000 caracteres", "Cuerpo en HTML. Si se envían text y html a la vez, los clientes capaces muestran el HTML y el resto, el texto plano."],
    ["replyTo", "string", "No", "≤ 254 caracteres", "Dirección de respuesta. Debe ser un email válido; el destinatario que responda escribirá a esta dirección."],
  ]));
body.push(para([
  "Un cuerpo mínimo válido queda así. Observe que el remitente no aparece: es responsabilidad del servicio, no de la app.",
], { keepNext: true }));
body.push(...codeBlock([
  "{",
  "  \"to\": \"cliente@ejemplo.com\",",
  "  \"subject\": \"Confirma tu cuenta\",",
  "  \"text\": \"Haz clic en el enlace para confirmar tu cuenta.\",",
  "  \"html\": \"<p>Haz clic en el <a href='…'>enlace</a> para confirmar.</p>\"",
  "}",
]));
body.push(h2("4.3 Límites operativos"));
body.push(para("Los límites protegen la cuota del proveedor y evitan que un fallo en una app (un bucle de reintentos agresivo, por ejemplo) consuma el canal de todo el grupo. Se aplican por clave y por IP en ese orden; un 429 siempre incluye la cabecera Retry-After con los segundos de espera sugeridos.", { keepNext: true }));
body.push(...dataTable("Tabla 3: límites aplicados a cada petición",
  ["Concepto", "Valor", "Qué ocurre al superarlo"],
  [36, 22, 42],
  [
    ["Ráfaga por clave", "20 envíos/minuto", "429 con Retry-After."],
    ["Techo sostenido por clave", "300 envíos/hora", "429 con Retry-After; espere a que la ventana se vacíe."],
    ["Paraguas por IP", "120 peticiones/minuto", "429; afecta también a peticiones sin clave válida (anti-flood)."],
    ["Destinatarios por mensaje", "25", "400 Datos inválidos."],
    ["Tamaño del cuerpo", "128 KB", "413 Cuerpo demasiado grande, antes de procesar nada."],
    ["Tiempo de envío", "15 segundos", "Si el proveedor tarda más, la petición termina en error; configure en su cliente un timeout mayor (30 s)."],
  ]));
body.push(para("Si una app necesita más caudal de forma sostenida (una campaña legítima de notificaciones, por ejemplo), no lo resuelva reintentando en bucle: pida al equipo del servicio una revisión de los límites de su clave. Subir el límite es una decisión deliberada y trazable; esquivarlo con segundas claves no está permitido y delata la auditoría."));
body.push(h2("4.4 Comportamiento del remitente"));
body.push(para([
  "El remitente visible (dirección y nombre) es el configurado en Admin · Email para el proveedor activo. El campo ",
  { t: "from", code: true },
  " no existe en el protocolo: si llega, la petición se rechaza con 400. Para dirigir las respuestas use ",
  { t: "replyTo", code: true },
  ", que sí está admitido. Tenga en cuenta también que el HTML del mensaje se entrega tal cual al cliente de correo del destinatario: la app es responsable de su contenido, de su legibilidad y de no incluir recursos externos rotos; el servicio no reescribe ni sanea el HTML de las apps.",
]));

// 5. Ejemplos de integración
body.push(h1("5. Ejemplos de integración"));
body.push(h2("5.1 curl (prueba rápida)"));
body.push(para("Para comprobar una clave recién creada sin escribir código, basta una petición curl. Una clave válida con contenido correcto responde 200 con el identificador del mensaje; una clave errónea responde 401 con el mismo mensaje genérico en todos los casos.", { keepNext: true }));
body.push(...codeBlock([
  "curl -s -X POST https://【dominio-de-atarama-account】/api/email/send \\",
  "  -H \"Authorization: Bearer atma_xxxx…\" \\",
  "  -H \"Content-Type: application/json\" \\",
  "  -d '{\"to\":\"destinatario@ejemplo.com\",\"subject\":\"Prueba\",",
  "       \"text\":\"Mensaje de prueba desde mi app.\"}'",
]));
body.push(h2("5.2 Node.js / TypeScript"));
body.push(para("El siguiente cliente mínimo encapsula lo esencial de una integración sana: timeout propio superior al del servicio, control de la cabecera Retry-After y reintentos solo en los casos reintentables (sección 6.2). Está escrito sin dependencias para que cada app lo adapte a su pila.", { keepNext: true }));
body.push(...codeBlock([
  "const BASE = \"https://【dominio-de-atarama-account】\";",
  "const KEY = process.env.ATARAMA_EMAIL_API_KEY;",
  "",
  "export async function enviarCorreo({ to, subject, text, html, replyTo }) {",
  "  for (let intento = 1; intento <= 3; intento++) {",
  "    const res = await fetch(`${BASE}/api/email/send`, {",
  "      method: \"POST\",",
  "      headers: {",
  "        Authorization: `Bearer ${KEY}`,",
  "        \"Content-Type\": \"application/json\",",
  "      },",
  "      body: JSON.stringify({ to, subject, text, html, replyTo }),",
  "      signal: AbortSignal.timeout(30_000), // el servicio corta en 15 s",
  "    });",
  "",
  "    if (res.ok) return await res.json(); // { ok, provider, id }",
  "",
  "    if (res.status === 429 || res.status === 502 || res.status === 503) {",
  "      const retryAfter = Number(res.headers.get(\"Retry-After\") ?? 0);",
  "      const espera = retryAfter > 0 ? retryAfter * 1000 : 2000 * 2 ** (intento - 1);",
  "      await new Promise((r) => setTimeout(r, espera));",
  "      continue; // reintento",
  "    }",
  "",
  "    // 400/401/413: error definitivo, no reintentar",
  "    const data = await res.json().catch(() => ({}));",
  "    throw new Error(`Envío rechazado (${res.status}): ${data.error ?? \"sin detalle\"}`);",
  "  }",
  "  throw new Error(\"El envío siguió fallando tras 3 intentos\");",
  "}",
]));
body.push(h2("5.3 Python"));
body.push(para("El equivalente en Python usa la librería requests y sigue la misma política de reintentos. La clave se lee del entorno, nunca del código.", { keepNext: true }));
body.push(...codeBlock([
  "import os, time",
  "import requests",
  "",
  "BASE = \"https://【dominio-de-atarama-account】\"",
  "KEY = os.environ[\"ATARAMA_EMAIL_API_KEY\"]",
  "",
  "def enviar_correo(to, subject, text=None, html=None, reply_to=None):",
  "    cuerpo = {\"to\": to, \"subject\": subject, \"text\": text, \"html\": html,",
  "              \"replyTo\": reply_to}",
  "    cuerpo = {k: v for k, v in cuerpo.items() if v}",
  "    for intento in range(3):",
  "        r = requests.post(f\"{BASE}/api/email/send\", json=cuerpo,",
  "                          headers={\"Authorization\": f\"Bearer {KEY}\"},",
  "                          timeout=30)",
  "        if r.ok:",
  "            return r.json()  # {\"ok\": True, \"provider\": …, \"id\": …}",
  "        if r.status_code in (429, 502, 503):",
  "            espera = int(r.headers.get(\"Retry-After\", 0)) or 2 * (2 ** intento)",
  "            time.sleep(espera)",
  "            continue",
  "        raise RuntimeError(f\"Envío rechazado ({r.status_code}): {r.text}\")",
  "    raise RuntimeError(\"El envío siguió fallando tras 3 intentos\")",
]));

// 6. Respuestas y política de reintentos
body.push(h1("6. Respuestas y política de reintentos"));
body.push(h2("6.1 Códigos de respuesta"));
body.push(para("Todas las respuestas llevan cuerpo JSON. En éxito devuelven ok en true, el proveedor que envió (resend, brevo o smtp) y el id del mensaje en ese proveedor, útil como justificante ante soporte. En error devuelven ok ausente o en false junto al campo error con un mensaje; los mensajes no revelan detalles internos ni distinguen entre clave inexistente y revocada.", { keepNext: true }));
body.push(...dataTable("Tabla 4: códigos de respuesta del endpoint",
  ["Código", "Significado", "Qué debe hacer la app"],
  [12, 44, 44],
  [
    ["200", [{ t: "Enviado. Cuerpo: " }, { t: "{ok:true, provider, id}", code: true }], "Registrar el id si quiere trazabilidad; nada más."],
    ["400", "Datos inválidos: JSON malformado, campo desconocido (p. ej. from), email incorrecto, límites de tamaño o asunto vacío.", "Es un fallo de la app: corregir el payload. No reintentar."],
    ["401", "Clave de API inválida: falta la cabecera, la clave no existe o está revocada.", "No reintentar. Revisar la clave en el gestor de secretos; si está revocada, pedir una nueva."],
    ["413", "Cuerpo demasiado grande (más de 128 KB).", "Reducir el contenido. No reintentar tal cual."],
    ["429", "Demasiados envíos: límite por clave o por IP superado.", "Reintentar respetando Retry-After; espaciar el envío."],
    ["502", "El proveedor de correo rechazó el envío o falló la red.", "Reintentar con backoff; si persiste, avisar al equipo del servicio."],
    ["503", "El servicio de envío no está configurado todavía (sin proveedor activo).", "Reintentar más tarde; avisar al equipo del servicio."],
  ]));
body.push(h2("6.2 Política de reintentos"));
body.push(para([
  "Reintente únicamente los casos 429, 502 y 503, con un máximo de tres intentos y backoff exponencial (2, 4 y 8 segundos) salvo que ",
  { t: "Retry-After", code: true },
  " indique otra cosa, en cuyo caso manda esa cabecera. Los códigos 400, 401 y 413 son definitivos: reintentarlos solo multiplica el problema y, en el caso de 429, agrava la saturación de la ventana. El servicio no deduplica mensajes: si su app reintenta sin saber si el primero llegó, puede duplicar el correo al destinatario; ante la duda, deje que la política de reintentos decida y acepte el pequeño riesgo de un 502 ocasional antes que duplicar entregas.",
]));
body.push(para("Diseñe el flujo de la app para que un envío fallido nunca bloquee silenciosamente al usuario: guarde la petición pendiente (cola, tabla o job) y avise por el canal que corresponda. Un correo de verificación que se pierde debe poder reenviarse desde la propia app con un clic, no a ciegas."));

// 7. Reglas de seguridad
body.push(h1("7. Reglas de seguridad de obligado cumplimiento"));
body.push(h2("7.1 Custodia de la clave"));
body.push(para([
  "La clave autoriza a gastar la cuota de correo de todo el grupo bajo el remitente del grupo: quien la tenga puede escribir a cualquier destinatario en nombre de Atarama. Por eso su custodia es responsabilidad explícita del equipo de cada app. Debe vivir solo en el backend, en variables de entorno o gestor de secretos; jamás en el frontend, en la app móvil, en repositorios, en logs ni en sistemas de tickets. Si una app expone la clave en código cliente, debe considerarse comprometida: avise de inmediato al equipo del servicio para revocarla y genere una nueva.",
]));
body.push(para("Comparta la clave con el mínimo número de personas y sistemas. En los despliegues, inyéctela como secreto del entorno (no dentro de imágenes ni de ficheros del repositorio). Si su plataforma soporta rotación de secretos sin redespliegue, úsela; si no, documente dónde vive la clave para que una rotación de emergencia no dependa de la memoria de una sola persona."));
body.push(h2("7.2 Uso responsable del canal"));
body.push(para("El canal es para correo que los destinatarios esperan recibir: transacciones de su app, verificaciones, avisos de cuenta y notificaciones activadas por el propio usuario. Está prohibido enviar publicidad no solicitada, listas compradas o correos masivos no transaccionales: además de incumplir la política del grupo, dañaría la reputación del dominio remitente para todas las apps. Cada app debe respetar las bajas de sus propios usuarios antes de enviar. El equipo del servicio revisa el historial de envíos y puede revocar una clave cuyo patrón de uso indique abuso (picos sostenidos contra los límites, destinatarios inválidos masivos, quejas)."));

// 8. Operación, soporte y preguntas frecuentes
body.push(h1("8. Operación, soporte y preguntas frecuentes"));
body.push(h2("8.1 Monitorización y auditoría"));
body.push(para("Cada envío real queda registrado en la actividad de Atarama Account como evento de sistema, con la clave que lo pidió, el resultado y la IP de origen; los intentos rechazados (401, 400) no se registran para no llenar el historial de ruido de bots. La retención de estos registros es de 7 días, alineada con la política de privacidad del servicio: si su app necesita trazabilidad a largo plazo, guárdela de su lado con el id del mensaje que devuelve la respuesta 200. El panel muestra además la fecha del último uso de cada clave, y el botón «Enviar mensaje» de Admin · Email permite al staff comprobar el canal de punta a punta sin escribir código."));
body.push(h2("8.2 Preguntas frecuentes"));
body.push(para([
  { t: "¿Puedo elegir el remitente de mis mensajes? ", b: true },
  "No. El remitente es único para todo el grupo y lo gestiona el servicio; en esta fase tampoco hay subdominios por app. Use el asunto y el contenido para identificar su app (por ejemplo «Tienda Web: tu pedido ya salió»), y replyTo para dirigir las respuestas.",
]));
body.push(para([
  { t: "¿Puedo enviar adjuntos? ", b: true },
  "Todavía no está soportado en el protocolo de esta fase. Si su caso lo necesita, plantéelo al equipo del servicio con el uso previsto: se evalúa como ampliación del endpoint, no como excepción puntual.",
]));
body.push(para([
  { t: "¿Qué pasa si cambio de proveedor o de remitente? ", b: true },
  "Nada para usted: el proveedor activo y sus credenciales son internos del servicio. Las respuestas indican qué proveedor envió cada mensaje (resend, brevo o smtp) por si acaso, pero las apps no toman ninguna decisión en función de ese valor.",
]));
body.push(para([
  { t: "¿La clave caduca? ", b: true },
  "No caduca: vale hasta que se revoca. Aunque no haya caducidad formal, la rotación periódica (por ejemplo cada seis meses o tras cambios de equipo) es una buena práctica recomendada, igual que para cualquier credencial.",
]));
body.push(para([
  { t: "¿Servirá esta clave para autenticar usuarios contra Atarama Account? ", b: true },
  "No. La clave solo autoriza el envío de correo. La federación de identidad entre apps (OIDC) está prevista como fase futura y se anunciará por el canal habitual cuando exista; hasta entonces, cada app sigue gestionando sus propias sesiones.",
]));
body.push(para([
  { t: "¿A quién acudo si algo no funciona? ", b: true },
  "Con el equipo propietario de Atarama Account. Facilite siempre: nombre de su app (el de la clave), hora exacta del intento, destinatario y, si hubo respuesta 200, el id del mensaje. Con esos cuatro datos el historial del servicio localiza el envío al instante.",
]));

// ── Documento ────────────────────────────────────────────────────────────────
const doc = new Document({
  styles: {
    default: {
      document: {
        run: { font: { ascii: "Times New Roman", eastAsia: "Times New Roman" }, size: 24, color: "000000" },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: "Times New Roman", eastAsia: "Times New Roman" }, size: 32, bold: true, color: P.primary },
        paragraph: { spacing: { before: 360, after: 160, line: 312 } },
      },
      heading2: {
        run: { font: { ascii: "Times New Roman", eastAsia: "Times New Roman" }, size: 28, bold: true, color: P.primary },
        paragraph: { spacing: { before: 240, after: 120, line: 312 } },
      },
    },
  },
  sections: [
    // Sección 1: portada — margen 0, sin pie
    {
      properties: { page: { size: pgSize, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: cover,
    },
    // Sección 2: índice — numeración romana
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.UPPER_ROMAN } },
      },
      footers: { default: pageFooter(false) },
      children: tocChildren,
    },
    // Sección 3: cuerpo — numeración arábiga desde 1
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: pgSize, margin: pgMargin, pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL } },
      },
      headers: {
        default: new Header({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ text: "Correo centralizado · Guía de integración", size: 18, color: "808080",
              font: { ascii: "Times New Roman" } })],
          })],
        }),
      },
      footers: { default: pageFooter(true) },
      children: body,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  const out = "/home/z/my-project/download/Guia-integracion-correo-centralizado-Atarama-Group.docx";
  fs.writeFileSync(out, buf);
  console.log("OK", out, buf.length, "bytes");
});
