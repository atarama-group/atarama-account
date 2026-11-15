// Expediente ANPDP — documento principal (contenido). Ejecutar con node.
const {
  buildCoverR1, h1, h2, body, b, t, tabla, tituloTabla, P,
  Document, Packer, Paragraph, TextRun, Header, Footer, PageNumber, NumberFormat,
  AlignmentType, TableOfContents, PageBreak, SectionType, PageOrientation, fs,
} = require('./expediente-lib.js');

const OUT = '/home/z/my-project/download/expediente-banco-datos-ANPDP.docx';

// ── Portada ──
const cover = buildCoverR1({
  title: 'Inscripción de Bancos de Datos Personales ante la ANPDP',
  subtitle: 'Expediente de trabajo con el inventario real de Atarama Account, listo para declarar en la plataforma SIPDP',
  englishLabel: 'ATARAMA GROUP · REGISTRO NACIONAL',
  metaLines: [
    'Responsable: Omar Antonio Atarama Chanduví («Atarama Group»)',
    'RUC: 10713187548 — persona natural con negocio',
    'Marco: Ley N.º 29733 de Protección de Datos Personales y su Reglamento',
    'Fecha del expediente: 15 de noviembre de 2026',
  ],
  footerLeft: 'Atarama Group — Atarama Account',
  footerRight: 'Documento de trabajo interno',
  palette: { bg: P.bg, accent: P.accent, ...P.cover },
});

// ── Contenido ──
const c = [];

c.push(h1('1. Qué es este expediente y para qué sirve'));
c.push(body([
  t('Este documento reúne, con los datos reales del sistema Atarama Account, todo lo que se necesita para inscribir los bancos de datos personales del servicio en el '),
  b('Registro Nacional de Protección de Datos Personales'),
  t(' que administra la Autoridad Nacional de Protección de Datos Personales (ANPDP) del Perú. La Ley N.º 29733 de Protección de Datos Personales prevé este registro y su Reglamento desarrolla la obligación de inscribir los bancos de datos de administración privada; la ANPDP (creada por la Ley N.º 31299) es la autoridad que supervisa el sistema. Inscribirse no es un trámite decorativo: es la formalidad que convierte el cumplimiento que el sistema ya practica (export de datos, borrado de cuentas, consentimiento sellado) en un cumplimiento verificable ante la autoridad.'),
]));
c.push(body([
  t('El inventario de la sección 4 se levantó directamente del esquema de la base de datos de producción: cada banco de datos que aquí se declara existe como tablas concretas, con campos concretos y con una finalidad concreta que ya está publicada en la Política de privacidad del servicio. Por eso este expediente no describe intenciones: describe lo que el sistema realmente hace hoy.'),
]));

c.push(h1('2. El trámite hoy: plataforma SIPDP, gratuito y con aprobación automática'));
c.push(body([
  t('Según la información publicada por las fuentes oficiales que se citan al final del documento, la inscripción de bancos de datos es hoy un trámite '),
  b('virtual, gratuito y de aprobación automática'),
  t(' a través de la plataforma del Sistema Integrado de Protección de Datos Personales (SIPDP), operada por la ANPDP/MINJUSDH. Desde el 31 de marzo de 2025 la inscripción no tiene costo. El flujo general es: (1) crear una cuenta de usuario en la plataforma — en el caso de una persona natural con negocio, sin necesidad de documento de representación adicional; (2) inventariar los bancos de datos que administra el responsable (este documento ya contiene ese inventario); (3) declarar cada banco con su finalidad, categorías de datos, titulares y transferencias (la sección 4 a 6 de este expediente aporta exactamente esos campos); (4) enviar y conservar el comprobante de inscripción; (5) actualizar la inscripción cuando cambie la estructura o las finalidades de los bancos declarados.'),
]));
c.push(body([
  t('Importante para las expectativas: el formulario final se llena dentro de la plataforma SIPDP y su interfaz puede pedir los campos con otros nombres o en otro orden. Este expediente está escrito para que quien llena el formulario solo tenga que copiar de aquí a allá. Los datos que faltan (domicilio fiscal exacto y datos de contacto directo) están marcados con el comodín 【…】 y se listan en la sección 8.'),
]));

c.push(h1('3. Datos del responsable del tratamiento'));
c.push(tituloTabla('Tabla 1. Datos que la plataforma pide del responsable del banco de datos'));
c.push(tabla(
  ['Campo del formulario', 'Valor para Atarama Group'],
  [
    ['Nombre o razón social del responsable', 'Omar Antonio Atarama Chanduví («Atarama Group»)'],
    ['Tipo de responsable', 'Persona natural con negocio'],
    ['RUC', '10713187548'],
    ['Domicilio del responsable', 'Perú — 【domicilio fiscal exacto, según el RUC registrado en SUNAT】'],
    ['Actividad económica del servicio', 'Servicio digital de cuenta única, créditos internos y aplicaciones del grupo (Atarama Account)'],
    ['Canales de contacto con los titulares', 'Soporte por tickets del panel, Libro de Reclamaciones virtual (/reclamaciones) y canales oficiales del grupo'],
    ['Correo para notificaciones de la autoridad', '【correo que el titular use para recibir notificaciones formales】'],
  ],
  [38, 62],
));
c.push(body([
  t('El responsable opera el servicio Atarama Account: una cuenta única para las aplicaciones del grupo, con inicio de sesión propio, verificación en dos pasos, saldo de créditos interno y soporte por tickets. Toda la actividad de tratamiento de datos personales del grupo pasa por esta plataforma, y los perfiles de privacidad (Política de privacidad, Política de cookies y Términos y aviso legal) ya identifican al responsable con el mismo RUC declarado aquí.'),
]));

c.push(h1('4. Inventario de bancos de datos (levantado del esquema real)'));
c.push(body([
  t('El sistema administra '),
  b('cinco bancos de datos'),
  t(', que corresponden a las familias de tablas de su base de datos PostgreSQL. Cada banco se declara con su finalidad, las categorías de datos que contiene, quiénes son sus titulares y por cuánto tiempo se conservan. Ninguno contiene categorías sensibles (salud, biometría, origen étnico o afines): la foto de perfil es voluntaria y los comprobantes son imágenes de pagos aportadas por el propio titular.'),
]));

c.push(h2('4.1 BD-01 — Usuarios de la cuenta'));
c.push(tabla(
  ['Campo', 'Contenido real'],
  [
    ['Tablas del sistema', 'User'],
    ['Finalidad', 'Crear y mantener la cuenta única del usuario, autenticarlo y aplicarle su configuración de seguridad y preferencias'],
    ['Categorías de datos', 'Identificación (nombre de usuario); contacto (correo electrónico opcional); imagen (foto de perfil opcional); credenciales (contraseña solo como hash salado; segundo factor TOTP cifrado); preferencias (opt-out de correos); consentimiento (fecha y versión de los Términos aceptados); estado de la cuenta (rol, suspensión, fechas)'],
    ['Titulares', 'Usuarios registrados de Atarama Account'],
    ['Conservación', 'Mientras la cuenta exista; la eliminación de la cuenta borra la fila y sus dependencias en una sola operación atómica'],
  ],
  [30, 70],
));

c.push(h2('4.2 BD-02 — Sesiones y auditoría de acceso'));
c.push(tabla(
  ['Campo', 'Contenido real'],
  [
    ['Tablas del sistema', 'Session, ActivityLog, RecoveryCode, OidcToken, OidcCode, OidcAuthorization'],
    ['Finalidad', 'Seguridad de la cuenta: sostener las sesiones activas, mostrar al usuario sus dispositivos conectados, detectar accesos ajenos y permitir la investigación de fraude'],
    ['Categorías de datos', 'Técnicos y de navegación: dirección IP, navegador declarado, fecha y hora de cada acceso, estado de cada sesión (activa/revocada), tokens de sesión y consentimientos de inicio de sesión federado (apps del grupo)'],
    ['Titulares', 'Usuarios registrados (incluidos los administradores)'],
    ['Conservación', 'Retención automática: el historial de actividad vencido se purga periódicamente (ventana corta, de días); las sesiones viven mientras estén activas o revocadas pendientes de limpieza'],
  ],
  [30, 70],
));

c.push(h2('4.3 BD-03 — Créditos y comprobantes de pago'));
c.push(tabla(
  ['Campo', 'Contenido real'],
  [
    ['Tablas del sistema', 'CreditAccount, CreditTransaction, DepositTicket'],
    ['Finalidad', 'Llevar el libro contable del saldo interno de créditos (recargas y consumos de las apps) y revisar los comprobantes de recarga que el usuario sube para acreditar su pago'],
    ['Categorías de datos', 'Financieros operativos: movimientos, montos, estados y referencias de pago; imagen del comprobante (fotografía aportada por el propio titular) y su descripción'],
    ['Titulares', 'Usuarios que recargan créditos'],
    ['Conservación', 'Mientras la cuenta exista (el libro es el registro autorizado para reclamos); se borra con la eliminación de la cuenta'],
  ],
  [30, 70],
));

c.push(h2('4.4 BD-04 — Soporte'));
c.push(tabla(
  ['Campo', 'Contenido real'],
  [
    ['Tablas del sistema', 'SupportTicket, SupportMessage'],
    ['Finalidad', 'Atender y dar seguimiento por escrito a los casos que los usuarios plantean; el historial completo queda en la conversación del ticket'],
    ['Categorías de datos', 'Contacto implícito (el usuario de la cuenta) y contenido aportado por el titular: mensajes de texto y adjuntos (imágenes o PDF) estrictamente ligados al caso'],
    ['Titulares', 'Usuarios registrados que abren tickets'],
    ['Conservación', 'Mientras la cuenta exista; los tickets y sus adjuntos salen en el export de datos y se borran con la cuenta'],
  ],
  [30, 70],
));

c.push(h2('4.5 BD-05 — Libro de Reclamaciones'));
c.push(tabla(
  ['Campo', 'Contenido real'],
  [
    ['Tablas del sistema', 'Reclamacion'],
    ['Finalidad', 'Cumplir la obligación del art. 149 del Código de Protección y Defensa del Consumidor y su Reglamento (D.S. 011-2011-PCM): mantener un libro de reclamaciones virtual ordenado y responder cada reclamo o queja en los plazos legales'],
    ['Categorías de datos', 'Contacto del consumidor (nombres, documento de identidad, domicilio, teléfono opcional, correo), datos del caso (producto o servicio, fecha del pedido, monto reclamado, descripción, tipo reclamo/queja) y respuesta del proveedor'],
    ['Titulares', 'Consumidores del servicio, con o sin cuenta registrada (el libro es público por ley)'],
    ['Conservación', 'Mientras subsista la obligación legal de conservar el libro; los datos no se usan para ningún fin distinto de responder el caso'],
  ],
  [30, 70],
));

c.push(h1('5. Transferencias de datos a terceros'));
c.push(body([
  t('El servicio no vende ni alquila datos personales y no comparte con terceros de publicidad o analítica (no existen en el sistema). Las únicas transferencias son las que la operación exige y están declaradas en la Política de privacidad: el '),
  b('procesador de pagos MercadoPago'),
  t(' para las recargas que pasan por su plataforma; el '),
  b('proveedor de correo electrónico'),
  t(' que entrega las cartas del grupo (respetando el bloqueo voluntario de correos que cada usuario activa o desactiva); las '),
  b('aplicaciones hermanas del grupo'),
  t(' que reciben la identidad del usuario por inicio de sesión federado (OIDC) solo cuando este autoriza a cada aplicación; y los '),
  b('proveedores de infraestructura'),
  t(' (hosting y base de datos) donde reside el servicio. Para el formulario SIPDP, estas transferencias se declaran como «transferencias a encargados y terceros por mandato del servicio» con las finalidades indicadas.'),
]));

c.push(h1('6. Medidas de seguridad declarables'));
c.push(body([
  t('El reglamento pide describir las medidas de seguridad del banco de datos. Las del sistema son verificables en código y en pruebas automatizadas: las contraseñas se guardan únicamente como hash salado; el secreto de la verificación en dos pasos se guarda cifrado con AES-256-GCM y hay códigos de recuperación; las sesiones viajan en una cookie httpOnly, Secure y SameSite que el JavaScript no puede leer; cada respuesta del servicio lleva una política de seguridad de contenido (CSP) con nonce; las acciones sensibles exigen reautenticación; los formularios públicos están limitados por dirección IP; los archivos subidos se validan por su contenido real (magic bytes) y tope de tamaño; y las descargas de adjuntos verifican sesión, propiedad y rol en cada petición. Las páginas legales del servicio documentan estas medidas para el público.'),
]));

c.push(h1('7. Derechos de los titulares y canales de ejercicio'));
c.push(body([
  t('Los derechos de acceso, rectificación, cancelación y oposición (ARCO) de la Ley N.º 29733 se ejercen desde el propio producto, sin formularios ni esperas: el usuario descarga todos sus datos en un ZIP con un JSON legible y sus archivos (que incluye la fecha y versión de los Términos que aceptó); rectifica su perfil, su contraseña y su segundo factor desde Seguridad; suprime su cuenta y todo su contenido desde la Zona de peligro con borrado atómico; y se opone a los correos con el bloqueo central. El canal de dudas y reclamos es el soporte por tickets y, para los reclamos de consumo, el Libro de Reclamaciones virtual. La autoridad de supervisión en materia de datos personales es la ANPDP; en materia de consumo, el INDECOPI.'),
]));

c.push(h1('8. Instrucciones para presentar y lo que falta completar'));
c.push(body([t('Pasos para llevar este expediente a la inscripción efectiva:')]));
c.push(tabla(
  ['Paso', 'Acción', 'Con qué'],
  [
    ['1', 'Crear la cuenta del responsable en la plataforma SIPDP', 'Navegador; RUC 10713187548; correo de contacto 【…】'],
    ['2', 'Abrir el trámite «Inscribir banco de datos en el Registro Nacional»', 'La plataforma es gratuita desde el 31/03/2025'],
    ['3', 'Declarar cada banco (BD-01 a BD-05) con finalidad, categorías, titulares y conservación', 'Copiar de la sección 4 de este expediente'],
    ['4', 'Declarar las transferencias a encargados y terceros', 'Copiar de la sección 5'],
    ['5', 'Describir las medidas de seguridad', 'Copiar de la sección 6'],
    ['6', 'Enviar y guardar el comprobante de inscripción', 'PDF que emite la plataforma'],
    ['7', 'Actualizar la inscripción cuando cambien los bancos (nuevas tablas o finalidades)', 'Este documento es la fuente: mantenerlo al día junto con la Política de privacidad'],
  ],
  [10, 48, 42],
));
c.push(body([
  b('Datos pendientes que solo el titular puede dar: '),
  t('el domicilio fiscal exacto asociado al RUC (consta en SUNAT), el correo para recibir notificaciones de la autoridad y, si la plataforma lo pide, un número de contacto directo. Cada uno está marcado con 【…】 en este documento para que se reemplace antes de enviar.'),
]));
c.push(tituloTabla('Tabla 2. Fuentes consultadas para el trámite (verificadas el 15/11/2026)'));
c.push(tabla(
  ['Fuente', 'URL'],
  [
    ['Ficha oficial del trámite «Inscribir banco de datos en el Registro Nacional de Protección de Datos Personales» (gob.pe)', 'https://www.gob.pe/8060-inscribir-banco-de-datos-en-el-registro-nacional-de-proteccion-de-datos-personales'],
    ['Nota oficial de MINJUSDH sobre la plataforma SIPDP y la gratuidad desde el 31 de marzo de 2025 (Red Interamericana de Protección de Datos Personales)', 'https://www.redipd.org/noticias/minjusdh-implementa-plataforma-agilizar-inscripcion-bancos-datos-personales'],
    ['Marco legal: Ley N.º 29733 de Protección de Datos Personales, su Reglamento y la Ley N.º 31299 que crea la ANPDP', 'Normas publicadas en el diario oficial El Peruano (verificar el texto vigente en SPIJ)'],
  ],
  [55, 45],
));
c.push(body([
  t('Nota final de honestidad del expediente: la descripción de la plataforma SIPDP y de la gratuidad del trámite proviene de las fuentes citadas, consultadas el 15 de noviembre de 2026; la interfaz final del formulario puede variar. Este documento no reemplaza la norma ni el asesoramiento legal profesional: es el material de trabajo ordenado para que la inscripción sea una tarea de copiar, pegar y enviar.'),
]));

// ── Documento ──
const doc = new Document({
  styles: {
    default: {
      document: {
        run: { font: { ascii: 'Times New Roman', eastAsia: 'SimSun' }, size: 24, color: '000000' },
        paragraph: { spacing: { line: 312 } },
      },
      heading1: {
        run: { font: { ascii: 'Times New Roman', eastAsia: 'SimHei' }, size: 32, bold: true, color: P.primary },
        paragraph: { spacing: { before: 360, after: 160, line: 312 } },
      },
      heading2: {
        run: { font: { ascii: 'Times New Roman', eastAsia: 'SimHei' }, size: 28, bold: true, color: P.primary },
        paragraph: { spacing: { before: 240, after: 120, line: 312 } },
      },
    },
  },
  sections: [
    {
      properties: { page: { size: { width: 11906, height: 16838 }, margin: { top: 0, bottom: 0, left: 0, right: 0 } } },
      children: cover,
    },
    {
      properties: {
        type: SectionType.NEXT_PAGE,
        page: {
          size: { width: 11906, height: 16838, orientation: PageOrientation.PORTRAIT },
          margin: { top: 1440, bottom: 1440, left: 1701, right: 1417 },
          pageNumbers: { start: 1, formatType: NumberFormat.DECIMAL },
        },
      },
      footers: {
        default: new Footer({
          children: [new Paragraph({
            alignment: AlignmentType.CENTER,
            children: [new TextRun({ children: [PageNumber.CURRENT], size: 18, font: { ascii: 'Times New Roman' } })],
          })],
        }),
      },
      children: [
        new Paragraph({
          spacing: { after: 240, line: 312 },
          children: [new TextRun({ text: 'Contenido', bold: true, size: 32, color: P.primary, font: { ascii: 'Times New Roman', eastAsia: 'SimHei' } })],
        }),
        new TableOfContents('Contenido', { hyperlink: true, headingStyleRange: '1-2' }),
        new Paragraph({
          spacing: { before: 120, after: 120, line: 312 },
          children: [new TextRun({
            text: 'Nota: si los números de página del contenido aparecen desactualizados, haz clic derecho sobre él y elige «Actualizar campos».',
            italics: true, size: 18, color: '888888', font: { ascii: 'Times New Roman' },
          })],
        }),
        new Paragraph({ children: [new PageBreak()] }),
        ...c,
      ],
    },
  ],
});

Packer.toBuffer(doc).then((buf) => {
  fs.writeFileSync(OUT, buf);
  console.log('OK', OUT, buf.length, 'bytes');
});
