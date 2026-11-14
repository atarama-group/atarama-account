// Contenido del informe v4 — cuarta auditoría, foco en el módulo de CRÉDITOS
// (la moneda interna del grupo en soles) estrenado el día anterior, más
// barrido de residuos del árbol de trabajo. Datos reales de la sesión:
// hallazgos H1-H4 corregidos, sección 7 de concurrencia en la suite de
// créditos, cuarentena de la migración abandonada y batería completa verde.
module.exports.build = ({ h1, h2, body, r, caption, makeTable }) => {
  const c = [];

  // ══ 1. Resumen ejecutivo ══════════════════════════════════════════════════
  c.push(h1("1. Resumen ejecutivo"));
  c.push(body([
    r("Esta cuarta auditoría (14 de noviembre de 2026) examina a fondo el módulo estrenado el día anterior: "),
    r("«Mis créditos», la moneda interna del grupo en soles", { bold: true }),
    r(" — saldo en céntimos enteros, recarga por MercadoPago con abono del neto tras comisión, gasto por las apps hermanas con la clave de cobro y créditos que viajan por OIDC. Cuando lo nuevo toca dinero dos veces (cobra MercadoPago y paga el usuario), la relectura adversaria se hace antes de seguir construyendo."),
  ]));
  c.push(body([
    r("La revisión de código encontró "),
    r("un bug de dinero real en el camino de carrera del gasto", { bold: true }),
    r(" (H1): cuando dos peticiones con la MISMA external_reference de la misma app llegaban en paralelo y una ya había ganado la fila, el perdedor buscaba al ganador SIN comprobar que fuera del mismo usuario y respondía ok:true con el transactionId de la fila ajena y el importe del pedido — la app habría entregado el producto sin cobrarlo. Se corrige comprobando usuario y tipo del ganador antes de responder; si el ganador es de otro usuario, el débito se revierte íntegro y la respuesta es 409. La suite nueva de concurrencia lo ejercita permanentemente (sección 7)."),
  ]));
  c.push(body([
    r("El barrido del árbol de trabajo encontró además "),
    r("43 ficheros sin trackear de una migración abandonada", { bold: true }),
    r(" (H4): un árbol de rutas /my-account duplicado con APIs viejas que no compilaba, un middleware no committeado que habría secuestrado el routing (mandaba al usuario con sesión al árbol muerto y protegía solo ese árbol, dejando /panel sin guardia de edge) y un kit completo de componentes ui que nada importa pero rompía el chequeo de tipos. Verificado primero por import exacto que nada del código vivo los referencia, todo el conjunto se puso en cuarentena bajo _attic/ sin borrar nada, y tsc y la build volvieron a quedar limpios."),
  ]));
  c.push(body([
    r("Los otros dos hallazgos eran visibles para el usuario: verificar una recarga ya confirmada respondía sin el abono real (el panel pintaba «+ S/ 0.00 acreditados») y las filas de recarga pendientes o fallidas mostraban «+ S/ 0.00» porque la UI ignoraba el importe solicitado. Ambos corregidos."),
  ]));
  c.push(body([
    r("Los ataques nuevos de concurrencia salieron todos RECHAZADOS: 20 gastos de S/ 1 en paralelo sobre saldo S/ 10 pagan exactamente 10 y dejan el saldo en 0.00 céntimos; 10 peticiones en carrera con la misma external_reference cobran UNA sola compra (9 se reembolsan y responden already:true); el replay de la referencia de otro usuario obtiene 409 con su saldo intacto; y una fila de GASTO no se deja verificar como recarga. Con la sección nueva, la batería completa del repositorio sube a "),
    r("384 comprobaciones en verde", { bold: true }),
    r(" (66 créditos, 121 pentest, 64 OIDC, 53 email, 36 perfil, 44 2FA)."),
  ]));
  c.push(body([
    r("Veredicto: "),
    r("APTO para producción, con los cuatro hallazgos corregidos y verificados", { bold: true }),
    r(". La aritmética del dinero no cede bajo carrera: la guardia atómica de saldo vive en la propia consulta SQL, la confirmación de recargas solo gana una vez por estado y el replay de referencias jamás cobra ni deja de cobrar dos veces."),
  ]));

  // ══ 2. Alcance y método ═══════════════════════════════════════════════════
  c.push(h1("2. Alcance y método"));
  c.push(h2("2.1 Qué se auditó y cómo"));
  c.push(body("El foco principal fue la superficie de créditos completa: la librería del dominio (lib/credits.ts: toCents/fromCents, intención de recarga, confirmación idempotente, verificación contra MercadoPago por external_reference y por id de pago, gasto atómico con su camino de carrera), las siete rutas nuevas (consulta de saldo e historial, recarga, verificación, gasto y saldo para apps, webhook público, simulador de QA), los claims de créditos en el id_token y el userinfo OIDC, el DDL de las dos tablas nuevas en el bootstrap, la pestaña del panel y la documentación para las apps hermanas. Cada función se releyó preguntando «¿cómo hago que pague dos veces, o que no pague, o que pague otro?»."));
  c.push(body("El método tuvo tres capas. Primera, la relectura adversaria del código con especial atención en los dos caminos donde dos peticiones pueden cruzarse: la confirmación de recargas (webhook contra botón Verificar) y el gasto con external_reference (reintento de app contra primera petición). Segunda, una sección nueva de concurrencia en la suite funcional que lanza peticiones reales en paralelo con curl y cuenta resultados uno a uno. Tercera, la batería completa de las seis suites contra la build standalone de producción local."));
  c.push(h2("2.2 El barrido del árbol de trabajo"));
  c.push(body([
    r("Antes de auditar el módulo se saneó el terreno: git status mostraba 43 ficheros sin trackear que no pertenecían a ninguna feature viva. Se verificó por importación exacta (grep del specificador completo desde cada fichero trackeado) que "),
    r("cero código vivo los referencia", { bold: true }),
    r(", se movieron intactos a _attic/migracion-abandonada/ con un LEEME que documenta qué eran y cómo se verificó la cuarentena, y se excluyó _attic del tsconfig. tsc --noEmit volvió a cero errores y la build a OK. La cuarentena conserva el trabajo por si algo fuera rescatable; nada se borró."),
  ]));

  // ══ 3. Hallazgos y correcciones ═══════════════════════════════════════════
  c.push(h1("3. Hallazgos y correcciones"));
  c.push(body("Cuatro hallazgos, todos corregidos y verificados en la misma sesión. H1 es el primero de la historia del proyecto que habría podido mover dinero de verdad (una venta sin cobro); los otros tres eran visibilidad rota o terreno contaminado. Ningún dato de usuario quedó afectado: el sistema corre en QA y la carrera de H1 exigía una app del grupo jugando con referencias repetidas en paralelo."));
  c.push(caption("Tabla 1: hallazgos de la auditoría v4"));
  c.push(makeTable(
    ["ID", "Gravedad", "Hallazgo", "Corrección y verificación"],
    [
      ["H1", "Crítica (dinero en carrera)", "En spendCredits, la carrera de P2002 sobre (appId, externalReference) buscaba a la fila ganadora SIN comprobar su usuario ni su tipo: un replay concurrente con la referencia de OTRO usuario respondía ok:true con el transactionId de la fila ajena y el importe del pedido — venta gratuita para la app que lo mandara. Detectado por relectura (el pentest secuencial no lo ve: exige paralelismo).", "El ganador solo cuenta si es del MISMO usuario y es un GASTO; en caso contrario el débito se revierte íntegro y se responde 409 duplicate_other_app. La sección 7 de la suite lo vigila permanentemente (7.9 y 7.9b: replay ajeno → 409 con saldo intacto)."],
      ["H2", "Media (respuesta incorrecta)", "POST /api/credits/verify sobre una recarga YA confirmada respondía {ok,status:'confirmed'} sin credited ni balance: el panel mostraba «+ S/ 0.00 acreditados» y «saldo S/ 0.00» al re-verificar una fila ya abonada.", "La respuesta temprana devuelve ahora el abono real de la fila (amountCents) y el saldo vivo del usuario, con already:true. Verificado en la suite (2.6 y flujo completo)."],
      ["H3", "Media (visibilidad del dinero)", "Las filas de recarga en pending o failed nacen con amountCents=0 (el NETO lo escribe la confirmación), y la pestaña pintaba «+ S/ 0.00» para cualquier recarga no confirmada — el usuario no veía CUÁNTO había pedido recargar.", "La UI muestra el importe solicitado (requestedCents) mientras la recarga no está confirmada y el neto cuando lo está. El detalle de la fila ya explicaba el estado; ahora el monto acompaña."],
      ["H4", "Alta (integridad del árbol)", "43 ficheros sin trackear de una migración abandonada: árbol /my-account duplicado que no compilaba (props viejas), un middleware no committeado que habría secuestrado el routing (con sesión → /my-account, y /panel sin guardia de edge) y un kit ui importado por nadie que rompía tsc (dependencias radix ausentes).", "Cuarentena completa en _attic/migracion-abandonada/ tras verificar cero referencias exactas desde código vivo, LEEME documental y exclusión del tsconfig. tsc en cero errores, build OK, y el barrido queda como paso estándar de la auditoría."],
    ],
    [7, 16, 44, 33]
  ));
  c.push(body([
    r("Lo que NO se encontró importa tanto como lo que sí: el webhook forjado sigue sin poder abonar nada (su cuerpo jamás se cree y con proveedor ausente responde 503 para que MercadoPago reintente cuando el owner arregle la configuración; con proveedor falso responde 200 procesado pero el abono queda en cero — verificado en 2.4c/2.4d); el simulador de QA sigue doblemente cerrado (variable CREDITS_SIM + rol owner, y el pentest confirma que sin la variable el endpoint NO existe: 404); la clave de email sigue sin poder gastar créditos; los cuerpos siguen estrictos (ningún campo extra pasa); y el saldo negativo sigue siendo imposible por construcción — la guardia vive en la cláusula WHERE del propio UPDATE, no en código de aplicación."),
  ]));

  // ══ 4. La sección 7: concurrencia ═════════════════════════════════════════
  c.push(h1("4. La sección 7: el dinero bajo carrera"));
  c.push(body("Los bugs de dinero en carrera son los que ningún pentest secuencial encuentra, así que la suite de créditos creció con una fase que lanza peticiones reales en paralelo (curl en background con wait) y cuenta los resultados uno a uno. Cuatro grupos de ataque, diez aserciones, todas en verde tras los fixes."));
  c.push(caption("Tabla 2: ataques de concurrencia y negocio (todos rechazados)"));
  c.push(makeTable(
    ["Grupo", "Ataque y resultado (todo rechazado)"],
    [
      ["Drenaje en paralelo (7.1-7.5)", "20 gastos de S/ 1 SIN external_reference, en paralelo, sobre saldo de S/ 10: EXACTAMENTE 10 responden 200, los otros 10 responden 402, el saldo final queda en 0 céntimos y existen 10 filas de gasto — ni un céntimo de más ni de menos."],
      ["Pedido repetido en carrera (7.6-7.8)", "10 peticiones paralelas con la MISMA external_reference (compra de S/ 5 sobre saldo de S/ 50): las 10 responden 200 (las 9 perdedoras de la carrera se reembolsan y responden already:true), el saldo final es exactamente S/ 45 y existe UNA sola fila de gasto — el pedido se cobra una vez pase lo que pase."],
      ["Replay entre usuarios (7.9-7.9b)", "Repetir la external_reference de una compra ajena con otro userId → 409 duplicate_other_app y saldo del usuario ajeno intacto. Es la regresión permanente de H1: antes de la corrección, la carrera podía responder ok:true con la fila del otro."],
      ["Cross-tipo (7.10)", "Verificar una fila de GASTO como si fuera recarga → 404 (el endpoint solo acepta recargas del propio usuario)."],
    ],
    [24, 76]
  ));
  c.push(body("Complementariamente, la sección 2 de la suite confirma el modelo de confianza del webhook de MercadoPago con proveedor configurado y token falso: el webhook se procesa (200) pero el abono permanece en cero porque la re-consulta a la API de MercadoPago no valida nada. El dinero solo entra cuando el propio proveedor, consultado con el token activo, dice «approved» y la external_reference corresponde a una recarga pendiente del usuario correcto."));

  // ══ 5. Regresión completa ═════════════════════════════════════════════════
  c.push(h1("5. Regresión completa tras los fixes"));
  c.push(body("La batería completa se re-ejecutó entera contra la build standalone de producción local después de los cuatro fixes. Resultado: 384 comprobaciones, cero fallos."));
  c.push(caption("Tabla 3: batería de regresión v4"));
  c.push(makeTable(
    ["Suite", "Comprobaciones", "Qué vigila"],
    [
      ["qa-credits.sh", "66 (55 + 11 nuevas)", "Saldo e historial, recarga con enlace MP en soles (y su camino de fallo), confirmación del NETO con simulador QA, idempotencia de confirmaciones, gasto de apps con atpa_, 402 sin fondos, replay de referencias, claims OIDC de créditos, multi-app, aislamiento por usuario, simulador cerrado y la sección 7 de concurrencia."],
      ["qa-pentest.sh", "121", "Las 108 pruebas permanentes + la sección CS de créditos (simulador inexistente sin CREDITS_SIM, webhook forjado, claves cruzadas y truncadas, sesión de usuario en endpoint de apps, balance sin userId)."],
      ["qa-oidc.sh", "64", "Autorización, PKCE, replay de códigos, redirect_uri, canje y userinfo — incluidos los claims credits/credits_cents."],
      ["qa-email-send.sh", "53", "Envío del grupo con claves atma_, configuración cifrada y límites."],
      ["qa-profile.sh", "36", "Perfil, avatar y foto con URLs firmadas."],
      ["qa-2fa.sh", "44", "TOTP, códigos de recuperación y bloqueo por intentos."],
    ],
    [20, 18, 62]
  ));

  // ══ 6. Recomendaciones ════════════════════════════════════════════════════
  c.push(h1("6. Recomendaciones (no corregidas en esta pasada)"));
  c.push(body("Cuatro puntos que no son bugs del código actual sino decisiones de producto que conviene tomar con calma, ordenadas por impacto en el dinero."));
  c.push(caption("Tabla 4: recomendaciones abiertas"));
  c.push(makeTable(
    ["R", "Tema", "Detalle y camino sugerido"],
    [
      ["R1", "Reembolsos de MercadoPago", "Si MP reembasa una recarga (chargeback, decisión del comprador), el saldo NO se descuenta: el libro no entiende de refunds. Camino: extender el webhook a type=refund con una fila type='refund' negativa y política de saldo insuficiente (¿hasta −X? ¿bloqueo?). Decisión de producto antes de producción con volumen real."],
      ["R2", "Pago múltiple de la misma preferencia", "Un enlace de preferencia MP puede pagarse más de una vez; la verificación acredita el primer approved y el segundo pago quedaría sin abonar (caso de soporte, no de robo). Camino: libro por payment-id (una fila de abono por pago aprobado de la misma external_reference, sumando nets) — conviene hacerlo junto a R1."],
      ["R3", "Límite de recarga por IP", "El límite de recargas (5 cada 10 min) es por IP: una oficina bajo NAT comparte cuota. Camino: limitar por usuario+IP cuando el volumen lo justifique; hoy el techo de 5/10 min es suficiente."],
      ["R4", "Historial y vista admin de créditos", "El historial del panel devuelve las últimas 50 transacciones sin paginación, y el staff no tiene vista de los saldos y movimientos del grupo (hoy solo la BD). Camino: paginación cursor y una pestaña admin de solo lectura cuando el volumen lo pida."],
    ],
    [7, 22, 71]
  ));

  // ══ 7. Conclusión ═════════════════════════════════════════════════════════
  c.push(h1("7. Conclusión"));
  c.push(body([
    r("El módulo de créditos sale de su primera auditoría con la propiedad que importa en un sistema de moneda: "),
    r("la aritmética no cede bajo carrera", { bold: true }),
    r(". Veinte gastos en paralelo dejan el saldo exacto; diez peticiones del mismo pedido cobran una sola vez; el replay ajeno se rechaza con el saldo intacto; y el único dinero que entra es el que MercadoPago, consultado directamente, declara aprobado para la recarga correcta. El hallazgo H1 — descubierto por relectura y no por el pentest, porque las carreras no se ven en secuencial — quedó no solo corregido sino vigilado para siempre por la sección 7."),
  ]));
  c.push(body([
    r("El barrido del árbol (H4) deja una lección de proceso para el resto del proyecto: el trabajo no committeado es superficie de riesgo silenciosa — un middleware nunca committeado habría secuestrado el routing si hubiera compilado. La cuarentena con LEEME es el patrón acordado: nada se borra, todo se documenta, y el árbol vuelve a compilar limpio."),
  ]));
  c.push(body([
    r("Quedan abiertas cuatro recomendaciones de producto (R1-R4), ninguna bloqueante para el volumen actual. El módulo queda "),
    r("APTO", { bold: true }),
    r(" para seguir creciendo sobre él."),
  ]));

  return c;
};
