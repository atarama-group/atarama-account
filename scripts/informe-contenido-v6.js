// Contenido del informe v6.6 — auditoría de CIERRE: los tres ítems de deuda
// de la v6.5 quedan cerrados (qa-sesiones en navegador, retención diferenciada
// de la auditoría admin, filtros + export CSV) y la v1 se declara cerrada.
// Datos reales de la sesión del 17 de noviembre de 2026.
module.exports.build = ({ h1, h2, body, r, caption, makeTable, P }) => {
  const c = [];

  // ══ 1. Resumen ejecutivo ══════════════════════════════════════════════════
  c.push(h1("1. Resumen ejecutivo"));
  c.push(body([
    r("Esta sexta auditoría (17 de noviembre de 2026) es la "),
    r("pasada de cierre", { bold: true }),
    r(" que la v6.5 dejó preparada: tres ítems de deuda explícita pendientes de cerrar antes de declarar terminada la versión 1 de Atarama Account. Los tres quedan implementados, regresados y documentados en esta sesión: la suite de sesiones volvió a ser fiable en su fase de navegador (de 9 fallos a cero), la auditoría de acciones de admin dejó de compartir la política de retención de 7 días del historial íntimo (ahora conserva 365 días) y ganó filtros combinables con exportación CSV."),
  ]));
  c.push(body([
    r("La lección técnica principal es de diagnóstico: los 9 fallos de qa-sesiones no eran ni de producto ni de navegador, sino de "),
    r("calidad del entorno de prueba", { bold: true }),
    r(" — era la única suite que borraba el directorio de build y corría contra un servidor de desarrollo siempre frío, que compila cada ruta bajo demanda y se comía los tiempos de espera del navegador. Pasarla al patrón standalone de producción que ya usaban las demás suites eliminó la clase entera de problema, y de paso quitó de la batería una recompilación completa al salir."),
  ]));
  c.push(body([
    r("La lección de producto es de integridad: la retención diferenciada destapó un agujero que existía desde el nacimiento de la auditoría admin — "),
    r("el usuario afectado podía destruir las filas de auditoría que lo mencionaban", { bold: true }),
    r(" borrando su propio historial (borrado total o evento a evento). Ahora las filas admin:true son intocables desde la cuenta afectada: la API las excluye del borrado propio, la vista deja de mostrarle la papelera y la retención de 365 días es la única que las retira."),
  ]));
  c.push(body([
    r("Con los tres ítems cerrados, la batería completa quedó en "),
    r("1093 comprobaciones en verde (25 suites, cero fallos)", { bold: true }),
    r(". Veredicto: "),
    r("la versión 1 de Atarama Account queda OFICIALMENTE CERRADA", { bold: true }),
    r("; lo que queda es roadmap de crecimiento, no deuda."),
  ]));

  // ══ 2. Alcance y método ═══════════════════════════════════════════════════
  c.push(h1("2. Alcance y método"));
  c.push(h2("2.1 Los tres ítems de cierre"));
  c.push(caption("Tabla 1: los ítems de deuda de la v6.5 y su resolución"));
  c.push(makeTable(
    ["Ítem (estado en v6.5)", "Resolución en v6.6", "Verificación"],
    [
      ["qa-sesiones: 9 FAIL de capa de navegador, reproducible tras reciclar el sandbox o en batería", "Causa raíz encontrada y eliminada: la suite era la única que borraba .next y corría bun run dev — servidor de desarrollo frío, compilación bajo demanda, timeouts del navegador reventados en cascada. Ahora usa el patrón standalone de producción (el mismo de qa-oidc/qa-2fa/qa-admin) con login de navegador endurecido según las lecciones v5.4 (doble clic en «Entrar», doble llenado del formulario tras la hidratación).", "Suite en solitario: 33/0 (antes 23/9). Sin recompilación al salir: el build queda listo para las suites siguientes."],
      ["Retención de la auditoría admin: todo el ActivityLog se purgaba a 7 días", "Dos políticas diferenciadas sobre la misma tabla: historial del usuario (admin:false) 7 días; auditoría de acciones de admin (admin:true) 365 días. La purga física en cada entrada a la app ejecuta ambas. Además, el borrado propio del usuario ya no toca filas de auditoría y la vista deja de mostrarle la papelera en esos eventos.", "Suite nueva qa-auditoria-admin.sh (41 comprobaciones): filas de 300 días sobreviven a la purga, el historial de 10 días muere, el borrado total del afectado deja la auditoría intacta."],
      ["Filtros + export CSV en la auditoría admin: pendiente desde el día uno", "La API acepta filtros combinables por query string (tipo de evento validado contra la lista única de tipos, actor, cuenta afectada, texto del detalle sin mayúsculas, rango de fechas) y el parámetro formato=csv que sirve el mismo listado filtrado como adjunto RFC 4180 con BOM UTF-8. La vista añade la barra de filtros y el botón de exportación.", "API: filtros por separado y combinados, 400 en tipo/fecha inválidos, vacío sin confirmar cuentas para actores desconocidos, 401/403 de permisos, CSV con cabecera exacta, escapado de comas y protección de permisos. Vista: filtro de texto y por acción desde el navegador."],
    ],
    [30, 46, 24]
  ));
  c.push(h2("2.2 El instrumento: una suite nueva y un orquestador ampliado"));
  c.push(body("El trabajo nuevo llegó con su propia suite de extremo a extremo, qa-auditoria-admin.sh (41 comprobaciones), que corre contra el servidor standalone de producción y cubre las tres áreas: retención (filas históricas sembradas directamente en la base de datos con fechas manipuladas, purga disparada por un login real), filtros y CSV por API directa, y la vista completa en navegador con su barra de filtros. El orquestador pasa de 24 a 25 suites; la nueva corre entre la de auditoría de correo y la de sesiones, y su limpieza es por prefijo de username para que una corrida interrumpida a la mitad nunca deje cuentas huérfanas."));

  // ══ 3. La causa raíz de qa-sesiones ═══════════════════════════════════════
  c.push(h1("3. qa-sesiones: la clase entera de bug, no el síntoma"));
  c.push(body([
    r("El diagnóstico partió de la comparación: qa-modal y qa-sesiones comparten casi el mismo código de login por navegador, pero una pasaba 25/0 y la otra caía 23/9 de forma reproducible. La diferencia no estaba en el login sino ARRIBA: qa-sesiones borraba .next a propósito y arrancaba "),
    r("bun run dev", { bold: true }),
    r(" — el único caso en toda la batería donde el servidor siempre está frío. En ese estado, la primera petición compila la ruta completa: la portada, el POST de login, el panel de seguridad; cada compilación se come el tiempo de espera que el navegador tenía asignado, el clic cae antes de que el formulario exista, y la fase B entera cae en cascada (incluido un 500 ilusorio de /api/auth/me, respuesta de un servidor dev mid-compilación, no del producto)."),
  ]));
  c.push(body([
    r("La corrección elimina la clase: la suite usa el servidor standalone de producción como el resto de las suites de navegador (con auto-construcción si el sandbox reciclado no tiene build), y el login del navegador incorpora las lecciones v5.4 que qa-oidc ya había destilado: esperar la portada hidratada, aceptar el banner de cookies antes de «Entrar», clicar dos veces con pausa, llenar el formulario dos veces (el control React nace al hidratarse) y esperar la URL del panel con 30 segundos. Un hallazgo añadido del propio arreglo: el check «historial muestra eventos» era de una UI anterior — el historial lleva tiempo siendo un mosaico sin contenido inline que abre su modal al clic; la suite ahora abre el modal real. También se corrigió el texto del mosaico, que prometía «90 días» de conservación cuando la política real es de 7. Con la migración de qa-modal (hallazgo H11) completada en la misma pasada, "),
    r("la batería ya no tiene NINGUNA suite corriendo contra un servidor de desarrollo", { bold: true }),
    r(": las 25 verifican siempre la build de producción que se va a servir."),
  ]));

  // ══ 4. Retención diferenciada ═════════════════════════════════════════════
  c.push(h1("4. Retención diferenciada: un registro, dos vidas útiles"));
  c.push(body([
    r("El historial de actividad y la auditoría de admin comparten tabla (ActivityLog) pero no naturaleza: el primero es la vista íntima de la propia cuenta — y a menos tiempo conservado, menos exposición de datos personales como la IP y el user-agent; la segunda es el "),
    r("registro de control cruzado del staff sobre dinero y cuentas de terceros", { bold: true }),
    r(" — depósitos aprobados, roles cambiados, suspensiones — y su valor es precisamente el histórico. Compartir la purga de 7 días hacía la auditoría inútil como registro: una revisión de hace dos semanas ya no existiría. Desde v6.6 la purga física (la misma que corre en cada entrada a la app) aplica dos ventanas: 7 días para las filas del usuario y "),
    r("365 días para las filas marcadas admin:true", { bold: true }),
    r(". La constante de la ventana admin es pública y documentada en el código: si una necesidad de cumplimiento pide más margen, es el número que se toca."),
  ]));
  c.push(body([
    r("La diferenciación destapó el hallazgo de producto más importante de la sesión: el borrado de historial del propio usuario — tanto el borrado total con confirmación y segundo factor como el borrado evento a evento — operaba sobre "),
    r("todas", { bold: true }),
    r(" las filas de su userId, incluidas las de auditoría. Un usuario suspendido podía borrar del sistema el registro de quién lo suspendió; la integridad del control cruzado dependía de la buena voluntad del afectado. La corrección tiene tres capas: la API excluye admin:true de ambos borrados (un intento sobre una fila protegida responde 404 sin confirmar nada), el listado del historial devuelve el flag admin para que la vista deje de pintar la papelera en esos eventos (no hay botón que prometa algo que la API denegará), y la retención de 365 días es la única fuerza que retira esas filas. La suite lo demuestra en las dos direcciones: tras el borrado total del afectado, sus filas de auditoría siguen contándose en la base de datos."),
  ]));
  c.push(body("De paso, la declaración del tipo ActivityType pasó de una unión literaria a una lista runtime única (ACTIVITY_TYPES): el tipo de TypeScript se deriva de la lista y la validación del filtro de la API la consume en tiempo de ejecución. Añadir un evento nuevo en el futuro es tocar un solo sitio — la lista — y el compilador y la API se actualizan solos."));

  // ══ 5. Filtros y CSV ══════════════════════════════════════════════════════
  c.push(h1("5. Auditoría admin con filtros y export CSV"));
  c.push(body([
    r("Con 25 tipos de evento y una ventana de 365 días, el listado plano de las últimas 150 acciones dejó de bastar. La API de auditoría acepta ahora cinco filtros combinables: "),
    r("tipo", { bold: true }),
    r(" (validado contra la lista única de tipos; uno desconocido responde 400 en lugar de devolver un listado vacío que parezca «no hubo»), "),
    r("actor", { bold: true }),
    r(" (el staff que ejecutó, incluidas sus auto-acciones de configuración), "),
    r("cuenta", { bold: true }),
    r(" (el afectado: excluye por diseño las auto-acciones, igual que la columna de la vista), "),
    r("q", { bold: true }),
    r(" (texto libre del detalle, insensible a mayúsculas) y "),
    r("desde/hasta", { bold: true }),
    r(" (rango de fechas con validación estricta del formato). Un username de actor o cuenta que no existe devuelve listado vacío con 200 — la ruta no confirma qué cuentas existen, la misma cortesía que el login."),
  ]));
  c.push(body([
    r("El "),
    r("formato=csv", { bold: true }),
    r(" sirve el MISMO listado filtrado como archivo adjunto: cabecera con columnas legibles (la acción con su etiqueta española y el tipo crudo para cruzar), escapado RFC 4180 — un detalle del registro con coma queda entrecomillado y sobrevive a Excel — y BOM UTF-8 para que los acentos se vean bien en el Excel de Windows. Comparte el cubo de límite por IP con el listado JSON: exportar no es una puerta de extracción sin fricción. En la vista, la barra de filtros se aplica al enviar (nunca a mitad de escritura), el botón «Exportar CSV» hereda los filtros aplicados, y «Limpiar» restaura el listado completo. La suite la ejercita desde el navegador: filtro de texto, filtro por acción sobre el select nativo (con el setter de la clase y el evento change para el React controlado) y restauración."),
  ]));

  // ══ 6. Hallazgos de la propia sesión ══════════════════════════════════════
  c.push(h1("6. Hallazgos y correcciones"));
  c.push(body("Seis hallazgos, todos de instrumental o copy, corregidos en la misma sesión; el código de producción de los tres ítems no recibió ninguna corrección por fallo de prueba — los filtros, el CSV y la retención pasaron a la primera. Es la continuación directa de la lección H5 de la v5: el instrumental también se audita. Los hallazgos H11 y H12 salieron de las propias baterías de regresión: una pasada la desveló qa-sesiones, la siguiente qa-modal y la tercera la suite nueva de auditoría — exactamente para lo que sirve correr la batería entera y no solo las suites tocadas."));
  c.push(caption("Tabla 2: hallazgos de la auditoría v6.6"));
  c.push(makeTable(
    ["ID", "Gravedad", "Hallazgo", "Corrección"],
    [
      ["H7", "Media (validez de la batería)", "qa-sesiones era la única suite que borraba .next y corría contra bun run dev: el servidor dev frío compilaba bajo demanda, reventaba los tiempos de espera del navegador y cascaba los 9 checks de la fase B (incluido un 500 ilusorio del endpoint /me). Reproducible tras reciclar el sandbox o en batería; «no era producto» solo se demostró comparando con qa-modal, idéntico en login y sin borrado.", "Suite migrada al patrón standalone de producción con auto-build; login endurecido (doble clic, doble llenado post-hidratación); recompilación final eliminada. 33/0 en solitario."],
      ["H8", "Media (integridad de la auditoría)", "El borrado de historial propio (total y evento a evento) alcanzaba las filas de auditoría admin:true del userId: el afectado destruía el registro de las acciones del staff sobre él. Preexistía a la v6.5 — nació con la tabla.", "DELETE excluye admin:true en ambas modalidades; 404 sin confirmación en intentos sobre filas protegidas; la vista recibe el flag admin y oculta la papelera. Regresado en la suite nueva (borrado total deja 4 filas de auditoría contables)."],
      ["H9", "Baja (aritmética del test propio)", "La primera siembra histórica de la suite nueva puso la fila de auditoría a 400 días para probar que «sobrevive a la purga de 7 días» — pero la retención admin nueva es de 365 días: la purga la eliminó LEGÍTIMAMENTE y 6 checks cascaron por datos mal diseñados, no por producto.", "La fila histórica se siembra a 300 días: fuera de la ventana del usuario (7 d), dentro de la de auditoría (365 d). Los seis checks pasan. La distinción que la suite vigila quedó más nítida."],
      ["H10", "Baja (copy contradictorio)", "El mosaico «Historial de actividad» prometía «Se conserva 90 días» — política que nunca existió (la real es 7 días) — y el check «historial muestra eventos» de qa-sesiones esperaba el texto de eventos en la página, cuando el historial es un mosaico que abre modal.", "Copy corregido a «Se conservan 7 días»; el check abre el modal real y busca los eventos dentro. Ambos cambios verificados por la propia suite."],
      ["H11", "Media (validez de la batería)", "qa-modal, la última suite en modo dev, mostró dos defectos en las baterías de esta pasada: su bloque A7 (el único login de navegador sin endurecimiento) cayó al flake de hidratación v5.4 en la segunda batería (A7a/A7b), y su reinicio de FASE B a veces no mataba el dev server — nombre de proceso distinto bajo bun — con lo que la fase B heredaba el bucket del límite de change-password y B4 caía en 429 espurio.", "A7 endurecido (clic doble, doble llenado, reintentos con el toast como criterio) y la suite entera migrada al standalone, donde el pkill acierta siempre y el reinicio resetea el límite de verdad. 25/0 en solitario. Tras v6.6 NINGUNA suite de la batería depende de un servidor dev."],
      ["H12", "Baja (aritmética del test propio)", "El check del listado base de la suite nueva exigía ver a R1 (la fila sembrada de 300 días) entre las 150 MÁS RECIENTES: con la base de datos de QA acumulando el backlog de baterías anteriores, el tope interno anti abuso dejaba fuera a la fila más antigua — el producto se portaba exactamente como está diseñado y el dato de prueba era el frágil.", "La presencia de R1 se exige vía los filtros que estrechan el subconjunto (tipo, actor, cuenta: allí ya se exigía y pasan), el listado base exige solo a R4 (reciente) y el CSV completo se verifica por cuenta afectada (exactamente 4 filas sembradas) — determinista con cualquier backlog."],
    ],
    [7, 15, 47, 31]
  ));

  // ══ 7. Regresión completa ═════════════════════════════════════════════════
  c.push(h1("7. Regresión completa tras los cambios"));
  c.push(body("La batería completa se re-ejecutó entera contra la build standalone de producción después de los tres ítems y de corregir los hallazgos. Resultado: 1093 comprobaciones, cero fallos, las 25 suites en verde (12 de smoke-test + 1081 de las demás, contadas suite por suite). La batería exigió cuatro pasadas para llegar al verde absoluto — y cada suite que cayó en una pasada cayó por un defecto del INSTRUMENTAL, nunca del producto: la propia batería funcionó como cámara de hallazgos del instrumental."));
  c.push(caption("Tabla 3: las suites que tocan lo cambiado en v6.6"));
  c.push(makeTable(
    ["Suite", "Comprobaciones", "Qué vigila"],
    [
      ["qa-auditoria-admin.sh (nueva)", "41", "Retención diferenciada con fechas manipuladas en BD (300 días sobreviven, 10 días mueren), borrado propio que respeta la auditoría, filtros API por separado y combinados, validaciones 400, permisos 401/403, CSV completo (cabecera, BOM, filtrado, RFC 4180) y la vista en navegador con su barra de filtros."],
      ["qa-sesiones.sh (reparada)", "34", "Las tres sesiones simultáneas por API (revocación remota, expulsión por cambio de contraseña, cierre total, autocierre) y la fase de navegador: login real, mosaicos de seguridad, modal de sesiones con badge, historial en su modal, toast y expiración del cierre ajeno — ahora con entorno determinista (el navegador limpia sus sesiones fantasma antes de crear la única ajena, el modal tiene exactamente un botón «Cerrar»)."],
      ["qa-modal.sh (migrada a standalone)", "25", "El modal de cambio de contraseña completo: validaciones en vivo (débil, repetida, incorrecta), generador, toasts, reset del modal, expiración de la vieja contraseña y rate limit tras reinicio REAL del servidor (el pkill standalone no falla como el del dev)."],
      ["qa-historial / qa-privacy / qa-delete", "sin cambios", "El flag admin nuevo en el listado del historial y la exclusión de auditoría del borrado propio son adiciones: las suites existentes de historial, privacidad y borrado total no cambian de veredicto — la batería completa lo confirma."],
    ],
    [22, 14, 64]
  ));

  // ══ 8. Qué queda (roadmap, no deuda) ══════════════════════════════════════
  c.push(h1("8. Qué queda: roadmap de crecimiento, no deuda"));
  c.push(body([
    r("Con los tres ítems cerrados no queda deuda técnica conocida de la v1: sin suite roja en el orquestador, sin pendiente marcado en el código, sin política de retención inconsistente. Lo que sí existe es un "),
    r("roadmap opcional", { bold: true }),
    r(" de valor por hora invertida, que no condiciona el cierre: notificaciones transaccionales al usuario (el correo de «tu depósito fue aprobado» aprovecharía la infraestructura de plantillas que ya existe y hoy el usuario se entera mirando el panel), passkeys/WebAuthn como complemento del 2FA TOTP (el modelo de credenciales cifradas ya encaja), límite de tasa persistente en base de datos (los contadores en memoria mueren con cada reinicio del servidor) y respaldos automáticos de la base de datos con un runbook de operación de una página."),
  ]));
  c.push(body("Lo que NO entra por decisión propia: más tipos de evento, más paneles, temas visuales, internacionalización o métricas complejas — cada adición a esta altura cuesta más QA que el valor que aporta, y el sistema ya tiene 25 tipos de evento auditables, 25 suites E2E y pentest permanente."));

  // ══ 9. Conclusión ═════════════════════════════════════════════════════════
  c.push(h1("9. Conclusión"));
  c.push(body([
    r("La pasada de cierre deja a Atarama Account en el estado que una v1 debe tener para declararse terminada: "),
    r("cada promesa del producto tiene una suite que la vigila en verde, cada registro tiene una vida útil coherente con su propósito y cada poder destructivo tiene una cerradura", { bold: true }),
    r(". La auditoría admin ya es un registro de cumplimiento de verdad — quién, qué, cuándo, desde dónde, filtrable y exportable, con un año de memoria — y ya no puede ser destruida por la persona de la que habla. La suite de sesiones volvió a ser un instrumento fiable porque el arreglo atacó la clase de bug y no el síntoma. El hallazgo H8 es el recordatorio del proyecto: la integridad de un registro de auditoría se diseña contra el actor MÁS interesado en borrarlo, que rara vez es un atacante externo y casi siempre es el propio dueño de la cuenta."),
  ]));
  c.push(body([
    r("Veredicto final: "),
    r("APTO — la versión 1 de Atarama Account queda oficialmente cerrada", { bold: true }),
    r(". Cualquier crecimiento a partir de aquí (notificaciones, passkeys, límites persistentes, operación) empieza sobre una base regresada, auditada y sin deuda conocida."),
  ]));

  return c;
};
