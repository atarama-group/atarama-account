// Generador del informe: Auditoría de cierre v1.0.0 — Atarama Account.
// Ejecutar: node /home/z/my-project/scripts/gen-informe-auditoria.js
const {
  Document, Packer, Paragraph, TextRun, AlignmentType, NumberFormat,
  SectionType, TableOfContents, PageBreak, Header,
} = require("docx");
const fs = require("fs");
const L = require("/home/z/my-project/scripts/informe-lib.js");

const OUT = "/home/z/my-project/download/Atarama-Account-Auditoria-v1.0.0.docx";

// ── Contenido del cuerpo ─────────────────────────────────────────────────────
const bodyChildren = [];

// 1. Resumen ejecutivo
bodyChildren.push(L.h1("1. Resumen ejecutivo"));
bodyChildren.push(L.body([
  L.plain("Esta auditoría cierra el ciclo de desarrollo de "),
  L.bold("Atarama Account 1.0.0"),
  L.plain(", examinando la última implementación (v6.9, sistema de notificaciones por correo e ingesta de avisos para las aplicaciones hermanas con OIDC) y verificando el estado completo del producto con su batería de pruebas de extremo a extremo. El trabajo auditado comprende el commit base 6ede58e (30 ficheros, 1 206 líneas añadidas) y el commit de cierre 4933932 (5 ficheros, 175 líneas), que corrige los hallazgos detectados durante esta misma revisión."),
]));
bodyChildren.push(L.body([
  L.plain("La auditoría detectó "),
  L.bold("cinco hallazgos corregidos"),
  L.plain(" (tres de cobertura de notificaciones y dos de coherencia con el estándar de privacidad del propio proyecto) y registró cuatro observaciones no bloqueantes que pasan a la lista de trabajo posterior al cierre. Tras las correcciones, la batería completa de 26 suites de QA se ejecutó en verde, incluida la suite nueva de notificaciones (40 comprobaciones) y la suite de pentest, cuyo veredicto es que ningún ataque de su catálogo tuvo éxito. Como paso previo al etiquetado se ejecutó además una segunda auditoría profunda pensando como atacante y como propietario, cuyo resultado (cinco lecciones, todas con parche aplicado) se documenta en el capítulo 8. El veredicto de esta auditoría es "),
  L.bold("APTO PARA EL CIERRE DE LA VERSIÓN 1.0.0"),
  L.plain(", con la deuda técnica menor documentada en el capítulo 6 como trabajo posterior."),
]));

// 2. Alcance y metodología
bodyChildren.push(L.h1("2. Alcance y metodología de la auditoría"));
bodyChildren.push(L.h2("2.1 Alcance"));
bodyChildren.push(L.body("El objeto principal de la revisión es el commit 6ede58e (v6.9): el módulo central de notificaciones src/lib/notify.ts, el API de ingesta POST /api/apps/notifications para las aplicaciones hermanas, el API y la interfaz de preferencias por categoría, el feed de notificaciones en el panel, la tabla AppNotification del esquema y el bootstrap DDL idempotente, y los dieciséis puntos de disparo cableados en las rutas de autenticación, dinero, soporte, libro de reclamaciones y OIDC. Como veredicto de cierre se revisó además la coherencia del conjunto con los estándares que el propio proyecto fijó en versiones anteriores: filtro único de opt-out en el envío, retención diferenciada por clase de dato, export completo de datos personales (Ley N.º 29733) y cobertura de auditoría admin."));
bodyChildren.push(L.h2("2.2 Metodología"));
bodyChildren.push(L.body("Se aplicaron tres métodos complementarios. Primero, lectura crítica línea a línea del diff completo, contrastando cada llamada nueva contra el contrato real de las bibliotecas existentes (sendEmail, corporateEmail, logActivity, guardApi) y contra el esquema de base de datos. Segundo, revisión de seguridad específica de la superficie nueva de ingesta: autenticación Basic con secreto comparado en tiempo constante contra su hash SHA-256, neutralidad del 404 para cuentas inexistentes y no autorizadas, límites por IP y por aplicación, y validación estricta del cuerpo. Tercero, verificación empírica: reconstrucción de producción, comprobación de tipos con tsc y lint, y ejecución de la batería completa de 26 suites sobre el build final tras aplicar las correcciones."));
bodyChildren.push(L.h2("2.3 Límites del ejercicio"));
bodyChildren.push(L.body("El entorno de QA corre deliberadamente sin proveedor de correo configurado, de modo que los envíos reales no son observables de extremo a extremo: lo verificado son las decisiones observables (filas guardadas, eventos de historial, preferencias, códigos HTTP) y la lógica de decisión de notify(), cuyo comportamiento con proveedor está tipado y aislado tras la interfaz sendEmail. El dedup de avisos vive en memoria del proceso, por lo que su garantía se asume para el despliegue de nodo único actual (véase el capítulo 6)."));

// 3. Sistema auditado
bodyChildren.push(L.h1("3. Sistema auditado: notificaciones e ingesta"));
bodyChildren.push(L.body([
  L.plain("El diseño implementa un único punto de decisión ("),
  L.bold("notify()"),
  L.plain(") con veinte tipos de aviso repartidos en cuatro categorías. La categoría de seguridad (once tipos: dispositivo nuevo, restablecimiento y cambio de contraseña, contraseña fijada por el staff, activación y desactivación de 2FA, regeneración de códigos, suspensión y reactivación, cierre de sesión por el staff y exportación de datos) sale siempre por correo transaccional a direcciones verificadas y no admite opt-out ni interruptor. Las categorías de dinero, soporte y aplicaciones respetan las preferencias del usuario (notifyMoney, notifySupport, notifyApps) que se gestionan con interruptores en Seguridad y quedan selladas en el historial. Todo aviso pasa por el filtro único de opt-out de send.ts y por las plantillas corporativas, que escapan el contenido."),
]));
bodyChildren.push(L.body([
  L.plain("La ingesta para aplicaciones hermanas ("),
  L.bold("POST /api/apps/notifications"),
  L.plain(") autentica con HTTP Basic sobre las credenciales OIDC de la app (client_id y client_secret, este último almacenado solo como hash y comparado en tiempo constante). Una app solo puede dejar avisos en cuentas que la autorizaron: un destino inexistente y un destino sin autorización devuelven el mismo 404 neutro, sin oráculo de cuentas. Los avisos se guardan en la tabla AppNotification, se muestran en Panel → Conectadas con contador de sin lectura, se registran en el historial y, si la categoría de aplicaciones está activada, salen por correo con botón hacia la URL https registrada. La respuesta formal del Libro de Reclamaciones, que en v6.8 quedaba solo en el panel, ahora llega al correo del consumidor como envío transaccional, en cumplimiento del Reglamento (D.S. 011-2011-PCM)."),
]));

// 4. Hallazgos
bodyChildren.push(L.h1("4. Hallazgos de la auditoría y su tratamiento"));
bodyChildren.push(L.body("La revisión detectó cinco hallazgos corregibles, todos cerrados en el commit 4933932 y verificados re-corriendo las suites afectadas sobre el build final. La tabla 1 resume cada hallazgo con su severidad, tratamiento y verificación."));
bodyChildren.push(L.tablatitulo("Tabla 1: hallazgos de la auditoría v6.9 y su cierre"));
bodyChildren.push(L.tabla([
  ["ID", "Severidad", "Hallazgo", "Tratamiento"],
  ["H1", "Media", "El abono automático por webhook de MercadoPago (el camino de producción normal) no enviaba correo; solo lo hacía el botón Verificar ahora.", "notify(recharge_confirmed) cableado en verifyRechargeByPaymentId, solo cuando la llamada ganó la carrera (already=false). Verificado con qa-payments y qa-credits."],
  ["H2", "Media", "La reversión automática de créditos por reembolso o contracargo (clawback) no avisaba al usuario, pese a que puede dejar el saldo negativo.", "notify(credit_refund) en la rama de clawback del webhook, solo cuando la reversión aplicó (clawed_back). Verificado con qa-credits."],
  ["H3", "Baja", "El tipo password_changed_by_staff estaba declarado en el catálogo pero sin cablear: el staff podía fijar la contraseña de otra cuenta sin aviso.", "notify cableado en Admin · Usuarios cuando la edición no es self. Verificado con qa-admin-edit."],
  ["H4", "Media", "AppNotification carecía de política de retención: crecía sin límite, contra el estándar de retención del proyecto.", "Retención de 180 días integrada en la purga global purgeOldActivity. Verificado con qa-notificaciones y qa-delete."],
  ["H5", "Media", "Las notificaciones de apps no salían en el export ZIP de datos personales, contra el derecho de acceso y portabilidad (Ley N.º 29733) que el propio export declara.", "Sección notificaciones_de_apps añadida a buildUserExport. Verificado con qa-privacy."],
], [8, 14, 44, 34]));
bodyChildren.push(L.body([
  L.plain("Se registran además dos observaciones que no requieren corrección. La segunda visita a una recarga ya confirmada (respuestas con "),
  L.plain("already=true", {}),
  L.plain(") no reenvía correo: es correcto por diseño, porque el webhook ya avisó en su momento y el dedup de diez minutos evita duplicados. Y el catálogo de veinte tipos queda tras el cierre con los veinte cableados, sin tipos muertos."),
]));

// 5. Batería
bodyChildren.push(L.h1("5. Cobertura de pruebas: batería completa en verde"));
bodyChildren.push(L.body("Sobre el build final (con los cinco hallazgos corregidos) se ejecutó la batería completa de 26 suites de extremo a extremo contra el servidor de producción standalone y la base PostgreSQL embebida de QA. Las 26 terminaron en verde, incluida la suite nueva qa-notificaciones (40 comprobaciones) incorporada por esta versión. La tabla 2 detalla el resultado por suite; para las suites que imprimen contador se indica el número de comprobaciones."));
bodyChildren.push(L.tablatitulo("Tabla 2: batería de QA de cierre — 26 de 26 suites en verde"));
bodyChildren.push(L.tabla([
  ["Suite", "Área", "Resultado", "Checks"],
  ["smoke-test", "Arranque y salud del sistema", "Verde", "—"],
  ["qa-support", "Tickets de soporte con adjuntos", "Verde", "—"],
  ["qa-reclamaciones", "Libro de Reclamaciones", "Verde", "—"],
  ["qa-legal-adjuntos", "Adjuntos legales", "Verde", "—"],
  ["qa-privacy", "Privacidad y export de datos", "Verde", "—"],
  ["qa-deposits", "Comprobantes externos Yape/Plin", "Verde", "—"],
  ["qa-credits", "Créditos, recargas y clawback", "Verde", "—"],
  ["qa-payments", "Checkout MercadoPago y webhook", "Verde", "—"],
  ["qa-profile", "Perfil y foto", "Verde", "—"],
  ["qa-historial", "Historial de actividad", "Verde", "—"],
  ["qa-recuperacion", "Recuperación de cuenta", "Verde", "—"],
  ["qa-e2e-recuperacion", "Recuperación de punta a punta", "Verde", "—"],
  ["qa-auditoria-correo", "Auditoría del correo", "Verde", "—"],
  ["qa-auditoria-admin", "Auditoría admin (filtros y CSV)", "Verde", "41"],
  ["qa-sesiones", "Sesiones y revocación", "Verde", "34"],
  ["qa-delete", "Borrado de cuenta", "Verde", "14"],
  ["qa-2fa", "Verificación en dos pasos", "Verde", "68"],
  ["qa-modal", "Modales de Seguridad", "Verde", "25"],
  ["qa-admin", "Panel de administración", "Verde", "—"],
  ["qa-admin-edit", "Edición de cuentas por el staff", "Verde", "—"],
  ["qa-email", "Configuración del correo", "Verde", "—"],
  ["qa-email-send", "Envío de correo y claves de app", "Verde", "—"],
  ["qa-oidc", "Login federado (OIDC)", "Verde", "—"],
  ["qa-notificaciones", "Notificaciones e ingesta (nueva)", "Verde", "40"],
  ["qa-pentest", "Catálogo de ataques", "Verde", "—"],
  ["prod-e2e", "Flujo de producción", "Verde", "—"],
], [22, 42, 14, 22], { centers: [false, false, true, true] }));
bodyChildren.push(L.body([
  L.plain("Contando solo las suites que imprimen contador, la batería suma 222 comprobaciones explícitas; sobre la referencia de la batería anterior (1 093 comprobaciones en 25 suites), la estimación total del conjunto supera las "),
  L.bold("1 130 comprobaciones"),
  L.plain(". La suite de pentest ejecuta su catálogo completo de ataques (autenticación, federación, dinero, inyección y abuso de límites) sin que ninguno tenga éxito, y las suites de dinero y créditos se re-corrieron expresamente tras cablear las notificaciones del webhook para confirmar que el camino de producción no se alteró."),
]));

// 6. Deuda técnica
bodyChildren.push(L.h1("6. Deuda técnica conocida y no bloqueante"));
bodyChildren.push(L.body("Cuatro elementos quedan documentados como deuda menor. Ninguno afecta a la seguridad ni a la corrección del cierre, pero conviene priorizarlos en el ciclo posterior a 1.0.0. La tabla 3 los lista con su riesgo y la mitigación actual."));
bodyChildren.push(L.tablatitulo("Tabla 3: deuda técnica posterior al cierre"));
bodyChildren.push(L.tabla([
  ["Elemento", "Riesgo", "Mitigación actual"],
  ["Dedup de avisos en memoria del proceso", "En un despliegue multi-instancia, dos réplicas enviarían el mismo correo.", "El despliegue actual es de nodo único (npm start); migrar el dedup a la BD si se escala horizontalmente."],
  ["Sin reintento ni cola para correos fallidos", "Un fallo del proveedor pierde ese aviso (best-effort documentado); no hay métrica de envíos.", "El historial de actividad y el evento email_send permiten reconstruir qué debió enviarse."],
  ["El feed del panel pagina a 50 avisos", "Un usuario con muchas notificaciones no ve las más antiguas en el panel.", "El export ZIP es completo, y la retención de 180 días acota el volumen."],
  ["Correos no observables E2E en QA", "Un error en la plantilla con proveedor real no se detectaría en la batería.", "Las plantillas están tipadas y centralizadas; añadir un proveedor de pruebas (SMTP local) a la batería."],
], [30, 40, 30]));
bodyChildren.push(L.body("Como línea de producto posterior al cierre, la documentación oficial de MercadoPago revisada durante esta auditoría confirma que Yape está soportado en Perú vía Payments API (token de un solo uso con celular y OTP de seis dígitos, payment_method_id yape, cuotas fijas en 1, estados binarios aprobado o rechazado y montos por el límite de la propia app Yape). Habilitaría recargas Yape automáticas, sin revisión manual de comprobantes, como tercera vía junto al comprobante externo y al checkout de MercadoPago; requiere credenciales de producción y aplica sus comisiones."));

// 7. Veredicto
bodyChildren.push(L.h1("7. Veredicto: cierre de la versión 1.0.0"));
bodyChildren.push(L.body([
  L.plain("El sistema entrega el alcance comprometido para 1.0.0: cuenta única con contraseñas y 2FA (TOTP con anti-replay), sesiones revocables con auditoría de acciones del staff, login federado OIDC con PKCE para las apps hermanas, correos con filtro único de opt-out y claves por aplicación, créditos con libro contable y recargas por MercadoPago y comprobante externo revisado, soporte con tickets y adjuntos, Libro de Reclamaciones con respuesta al consumidor, export y borrado de datos, retención diferenciada e integridad anti-borrado en la auditoría, y desde v6.9 un sistema de notificaciones con categorías, preferencias e ingesta para las apps del grupo. Los cinco hallazgos de esta auditoría están corregidos, la batería completa de 26 suites está en verde sobre el build final y el pentest no registra éxito de ataque alguno."),
]));
bodyChildren.push(L.body([
  L.bold("Veredicto: APTO PARA EL CIERRE — Atarama Account 1.0.0 queda cerrada con la fecha de esta auditoría. "),
  L.plain("El trabajo posterior (dedup distribuido, reintentos de correo, observabilidad de envíos y la evaluación de Yape automático) queda registrado como lista de trabajo de la siguiente versión, sin carácter bloqueante. Todo cambio futuro sobre el núcleo debe pasar por la misma batería, que es hoy la garantía de continuidad del producto."),
]));

// 8. Auditoría profunda pre-etiquetado
bodyChildren.push(L.h1("8. Auditoría profunda pre-etiquetado (commit 8e089fa)"));
bodyChildren.push(L.body("Antes de etiquetar la versión se ejecutó una segunda pasada, con mentalidad de atacante y de propietario a la vez: recorrer la superficie de ataque completa buscando lo olvidado, y contrastar además lo que el producto promete en sus páginas legales contra lo que realmente hace. El resultado se divide en dos listas: lo verificado sólido (no se tocó) y lo olvidado (parcheado en el commit 8e089fa y verificado con reconstrucción de producción, suites y prueba directa de cabeceras y del nuevo endpoint)."));
bodyChildren.push(L.h2("8.1 Superficie verificada como sólida"));
bodyChildren.push(L.body("El inventario de defensa resultó completo y coherente: cookies de sesión httpOnly, Secure y SameSite=Lax; JWT HS256 con algoritmo clavado, identificador de sesión revocable en base de datos y corte instantáneo por suspensión; límites anti fuerza bruta por IP y por cuenta en el inicio de sesión, la verificación de 2FA y la recuperación de contraseña; webhook de MercadoPago que jamás confía en su cuerpo (re-consulta el pago a la API) y limitado a 60 por minuto; herramienta de simulación de QA cerrada con doble puerta (variable de entorno y sesión de propietario); imágenes validadas por bytes mágicos, nunca por el Content-Type declarado; redirect_uri de OIDC con coincidencia exacta contra el registro; rol de staff verificado en base de datos en cada ruta de administración; revisiones de depósitos idempotentes; y ningún secreto en el repositorio (solo .env.example con placeholders)."));
bodyChildren.push(L.h2("8.2 Lo olvidado y su parche"));
bodyChildren.push(L.tablatitulo("Tabla 4: lecciones de la auditoría profunda y su corrección"));
bodyChildren.push(L.tabla([
  ["ID", "Lo olvidado", "Parche aplicado"],
  ["L1", "Verificación de cabeceras incompleta: el escaneo buscó CSP en middleware.ts y next.config y probó cabeceras sobre /api — pero el middleware de Next 16 se llama proxy.ts y su matcher excluye /api. La CSP con nonce SÍ existía para las páginas (proxy.ts); lo que faltaba era CSP en /api y assets, y el texto legal decía «cada respuesta».", "CSP base en next.config que cubre ahora TODAS las respuestas (incluida /api) y texto legal ajustado al alcance real: nonce por petición en páginas y política base en todo. Lección de método: inventariar el fichero de middleware real de la versión de Next en uso, no solo los nombres clásicos."],
  ["L2", "El export ZIP de datos armaba la sección de notificaciones sin techo: una cuenta veterana podía clavar el endpoint con un ZIP gigante.", "Techo de 2 000 notificaciones más recientes, con aviso dentro del propio JSON cuando se alcanza."],
  ["L3", "No existía endpoint de salud para monitores de uptime o balanceadores: una app con la base de datos caída respondía 200 en el índice.", "GET /api/health con ping real a la base de datos: 200 con db up y 503 con db down (ambos caminos verificados)."],
  ["L4", "El escaneo de dependencias (CVEs) nunca se había corrido: el runtime sale limpio, pero el toolchain de desarrollo acumula 5 avisos altos en la cadena del CLI de Prisma.", "Documentado: ninguna CVE alcanza al despliegue en producción; subir el CLI a Prisma 7 (cambio que rompe) queda planificado para el ciclo siguiente."],
  ["L5", "El .env versionado lleva a propósito una URL de base de datos inválida (file:) para forzar a QA a usar su Postgres embebido; nadie lo había documentado y un despliegue despistado arrancaría con la base muerta.", "Runbook: el despliegue real debe apuntar a un Postgres gestionado; la conducta del nuevo /api/health (503) hace el error evidente en el primer sondeo."],
], [8, 44, 48]));
bodyChildren.push(L.body([
  L.bold("Cierre tras la segunda pasada: "),
  L.plain("los cinco hallazgos del capítulo 4 y las cinco lecciones de esta pasada quedan corregidos y verificados; el producto no promete ninguna defensa que no tenga, y no tiene ninguna defensa prometida sin verificar. La versión 1.0.0 queda apta para etiquetar con la confianza de haber mirado el sistema también desde el lado del atacante."),
]));

// ── Documento ────────────────────────────────────────────────────────────────
const doc = new Document({
  styles: {
    default: {
      document: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimSun" }, size: 24, color: "000000" },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei" }, size: 32, bold: true, color: L.P.primary },
        paragraph: { spacing: { before: 360, after: 160, line: 380 } },
      },
      heading2: {
        run: { font: { ascii: "Times New Roman", eastAsia: "SimHei" }, size: 30, bold: true, color: L.P.primary },
        paragraph: { spacing: { before: 240, after: 120, line: 360 } },
      },
    },
  },
  sections: [
    // Sección 1: portada — margen 0, sin pie
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: L.buildCoverR1({
        title: "Auditoría de cierre de la versión 1.0.0",
        subtitle: "Sistema de notificaciones (v6.9) e ingesta de apps hermanas — veredicto final",
        englishLabel: "ATARAMA ACCOUNT RELEASE AUDIT",
        metaLines: [
          "Proyecto: Atarama Account — grupo Atarama",
          "Commits auditados: 6ede58e (v6.9) y 4933932 (cierre)",
          "Batería de QA: 26 de 26 suites en verde",
          "Fecha: 18 de noviembre de 2026",
        ],
        footerLeft: "Atarama Group",
        footerRight: "Uso interno",
        palette: L.P,
      }),
    },
    // Sección 2: índice — sin numeración de página (opción permitida por la escena)
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: { size: { width: 11906, height: 16838 }, margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 } },
      },
      children: [
        new Paragraph({
          alignment: AlignmentType.CENTER, spacing: { before: 480, after: 360 },
          children: [new TextRun({ text: "Contenido", bold: true, size: 32, font: { ascii: "Times New Roman", eastAsia: "SimHei" }, color: L.P.primary })],
        }),
        new TableOfContents("Tabla de contenido", { hyperlink: true, headingStyleRange: "1-2" }),
        new Paragraph({
          spacing: { before: 200 },
          children: [new TextRun({
            text: "Nota: este índice se genera mediante campos de Word. Tras editar el documento, haga clic derecho sobre el índice y elija Actualizar campos para refrescar los números de página.",
            italics: true, size: 18, color: "888888", font: L.FONT_BODY,
          })],
        }),
        // Sin PageBreak final: el cuerpo es una sección NEXT_PAGE aparte — un
        // salto aquí más el salto de sección produciría una página en blanco.
      ],
    },
    // Sección 3: cuerpo — arábigos desde 1
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838 },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
      },
      headers: { default: new Header({ children: [new Paragraph({
        alignment: AlignmentType.CENTER,
        children: [new TextRun({ text: "Atarama Account — Auditoría de cierre v1.0.0", size: 18, color: "808080", font: L.FONT_BODY })],
      })] }) },
      footers: { default: L.footerPagina() },
      children: bodyChildren,
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log("escrito:", OUT, buf.length, "bytes");
});
