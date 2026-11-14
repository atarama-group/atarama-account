// Contenido del informe v5 — quinta auditoría: decisión de POLÍTICA (el fin de
// los reembolsos) + barrido transversal nuevo del pentest. Datos reales de la
// sesión: clawback automático implementado y regresado (sección 8 de qa-credits),
// sección X del pentest (homoglifos, coerción, reembolsos forjados, cookie),
// hallazgo H5 del propio pentest corregido y batería completa de 6 suites verde.
module.exports.build = ({ h1, h2, body, r, caption, makeTable }) => {
  const c = [];

  // ══ 1. Resumen ejecutivo ══════════════════════════════════════════════════
  c.push(h1("1. Resumen ejecutivo"));
  c.push(body([
    r("Esta quinta auditoría (14 de noviembre de 2026) nace de una decisión del dueño del proyecto a partir de la recomendación R1 de la v4: "),
    r("«no quiero que haya reembolsos»", { bold: true }),
    r(". La respuesta ingenieril tiene dos partes honestas. Primera: NADIE puede impedir que el dinero vuelva — el comprador abre una disputa en MercadoPago, su banco ejecuta un contracargo, o el propio dueño de la cuenta MP devuelve un pago desde su panel; eso ocurre fuera de cualquier sistema. Segunda — y es lo que importa: el sistema SÍ puede garantizar que un reembolso jamás deje créditos en circulación ni deje al grupo en pérdida. Eso es lo que desde hoy está implementado, regresado y documentado."),
  ]));
  c.push(body([
    r("La "),
    r("política de no-reembolso", { bold: true }),
    r(" funciona así: cuando MercadoPago informa por el webhook que el dinero de una recarga volvió (estado refunded o charged_back, verificado siempre re-consultando la API de MP y nunca creyendo el cuerpo), los créditos que esa recarga acreditó se REVIERTEN automáticamente en la misma transacción del libro: una fila type=refund por el neto completo, el saldo baja en la misma operación, y queda un registro de actividad. La reversión no lleva guardia de fondos a propósito: el saldo puede quedar NEGATIVO, y un saldo negativo bloquea todo gasto con la guardia atómica que ya existía — es la deuda que el usuario salda al recargar de nuevo. El mismo reembolso avisando dos veces revierte una sola vez (external_reference sintética refund:{pago}), y no existe ningún endpoint ni flujo manual de reembolso que pueda abrirse por error."),
  ]));
  c.push(body([
    r("El barrido transversal nuevo (sección X del pentest) atacó categorías que las fases anteriores no cubrían y salió TODO-RECHAZADO: los homoglifos no pueden nacer como cuentas («admın» con i sin punto, «аdmin» con a cirílica, «admin» con espacio de ancho cero: el charset del username los rechaza), la coerción de tipos no llega a la base de datos (userId como array, importe como string, 1e309 infinito, username como objeto), los webhooks de reembolso forjados son procesados pero no tienen ningún efecto (el cuerpo no se cree: sin re-consulta a MP no pasa nada), y la cookie de sesión lleva sus tres banderas (HttpOnly, SameSite=Lax, Secure)."),
  ]));
  c.push(body([
    r("La revisión del propio pentest encontró un hallazgo instructivo (H5): la re-activación de la cuenta víctima tras la prueba B13 llevaba "),
    r("rota desde siempre", { bold: true }),
    r(" — la variable de entorno iba DESPUÉS del script de node, donde node la lee como argumento y no como entorno, así que el usuario quedaba suspendido en silencio para el resto de la suite. Corregido; es la clase de error que una auditoría del instrumental también debe cazar."),
  ]));
  c.push(body([
    r("Con la sección 8 de créditos (15 aserciones nuevas) y la X del pentest (18 nuevas), la batería completa queda en "),
    r("419 comprobaciones en verde", { bold: true }),
    r(" (83 créditos, 139 pentest, 64 OIDC, 53 email, 36 perfil, 44 2FA). Veredicto: "),
    r("APTO; la recomendación R1 queda CERRADA por implementación, no por promesa", { bold: true }),
    r("."),
  ]));

  // ══ 2. Alcance y método ═══════════════════════════════════════════════════
  c.push(h1("2. Alcance y método"));
  c.push(h2("2.1 Qué se implementó y cómo se probó"));
  c.push(body("El núcleo nuevo es clawbackRecharge en la librería del dominio de créditos, llamado desde verifyRechargeByPaymentId cuando la re-consulta a MercadoPago devuelve refunded o charged_back para un pago cuya recarga ya confirmó. La misma re-consulta que antes respondía «ya confirmada» sin mirar el estado vivo — el hueco exacto que la v4 recomendó cerrar. El simulador de QA ganó el modo action=refund (misma doble puerta CREDITS_SIM + owner) para poder regresar el flujo completo sin un MercadoPago real, y el botón «Verificar» del panel también marca como muertas las recargas pendientes cuyo pago aparece reembolsado antes de confirmarse jamás."));
  c.push(body("La regresión vive en la sección 8 de qa-credits.sh (15 aserciones): recarga con neto 10, gasto de 2, reembolso informado, reversión automática exacta (saldo −2.00), fila del libro type=refund por el neto completo, gasto bloqueado con 402 en negativo, idempotencia del doble aviso, recuperación al recargar de nuevo y cuerpo estricto del modo refund. El pentest permanente creció con la sección X (18 comprobaciones) descrita en la sección 3 de este informe."));
  c.push(h2("2.2 Dónde queda documentada la política"));
  c.push(body("docs/creditos-para-apps.md incorpora la política en «Qué NO hay (a propósito)»: no existe el reembolso; si el dinero vuelve, los créditos se revierten solos; el saldo puede ser negativo y las apps hermanas deben tratar credits < 0 como cuenta bloqueada por reversión (los claims OIDC y la API de saldo pueden devolverlo). El panel del usuario muestra la fila de reversión con su icono propio y, cuando el saldo es negativo, un aviso rojo que explica qué pasó y cómo salir (recargar). Nadie del equipo procesa reembolsos a mano: la única puerta de entrada es la re-consulta a MercadoPago."));

  // ══ 3. La sección X del pentest ═══════════════════════════════════════════
  c.push(h1("3. La sección X: barrido transversal (18 ataques, todos rechazados)"));
  c.push(caption("Tabla 1: grupos de ataque de la sección X"));
  c.push(makeTable(
    ["Grupo", "Ataques (todos rechazados)"],
    [
      ["Homoglifos y Unicode (X-UN1..4)", "«admın» con i sin punto (U+0131) → 400; «аdmin» con a cirílica (U+0430) → 400; «admin» con espacio de ancho cero (U+200B) → 400; «OWNER» en mayúsculas → 409 (el lowercase del registro lo choca contra el owner real). Nadie puede nacer con un nombre que imite al staff: el charset [a-z0-9._-] lo impide estructuralmente."],
      ["Coerción de tipos (X-TC1..5)", "userId como array → 400; importe como string «5» → 400; importe 1e309 (infinito en el parseo) → 400; username como objeto en el login → 400; transactionId como objeto en la verificación → 400. Nada llega a Prisma con un tipo que no es."],
      ["Reembolsos forjados (X-CR1..4)", "Webhook type=refund forjado con proveedor falso → 200 sin ningún efecto (el cuerpo no se cree: la re-consulta a MP falla y la política no se abre desde fuera); payment.updated de un pago inexistente → 200 sin efectos; webhook con JSON roto → 400. El clawback solo puede dispararlo el propio MercadoPago, consultado con el token del proveedor activo."],
      ["Higiene de la cookie (X-CK1..3)", "La cookie de sesión lleva HttpOnly (el JS no la lee), SameSite=Lax (los POST cross-site no la llevan: CSRF cortado por diseño, y Lax sigue dejando pasar el SSO federado por redirección) y Secure en producción."],
    ],
    [24, 76]
  ));

  // ══ 4. Hallazgos y correcciones ═══════════════════════════════════════════
  c.push(h1("4. Hallazgos y correcciones"));
  c.push(body("Dos hallazgos, ambos de instrumental de pruebas, corregidos en la misma sesión. El código de producción del clawback nació con su regresión en verde a la primera pasada de diseño; los fallos que aparecieron fueron del propio test y del pentest, que es exactamente para lo que sirven las baterías."));
  c.push(caption("Tabla 2: hallazgos de la auditoría v5"));
  c.push(makeTable(
    ["ID", "Gravedad", "Hallazgo", "Corrección y verificación"],
    [
      ["H5", "Media (validez de la batería)", "La re-activación de la cuenta víctima tras la prueba B13 del pentest llevaba rota desde su nacimiento: la variable de entorno (V=\"$VI\") iba DESPUÉS del script de node, donde node la interpreta como argumento posicional y no como entorno. La suspensión de B13 quedaba aplicada para TODO el resto de la suite en silencio (los usos posteriores de la víctima esperaban rechazos, así que nada fallaba ruidosamente — el error solo se manifestó cuando la sección X nueva pidió una cuenta SANA: 401 con sesión fresca).", "El env va ANTES de node, igual que en la línea de suspensión. La víctima queda sana tras B13 y la sección X pasa completa. Lección incorporada al informe: el instrumental también se audita."],
      ["H6", "Baja (aritmética del test propio)", "La primera pasada de la sección 8 del clawback mezcló dos semánticas: el simulador de QA acredita EXACTAMENTE el neto que se le pasa (no aplica comisión como el flujo real), así que esperar «9.85 por una recarga de 10» era incorrecto y arrastró cuatro aserciones (fila del libro, recuperación y saldo final).", "Los números del test fijados al neto real (10.00): 83 aserciones de créditos en verde. El código de producción no tuvo ningún cambio por este hallazgo."],
    ],
    [7, 16, 44, 33]
  ));

  // ══ 5. Regresión completa ═════════════════════════════════════════════════
  c.push(h1("5. Regresión completa tras los cambios"));
  c.push(body("La batería completa se re-ejecutó entera contra la build standalone de producción local después de implementar la política y corregir los hallazgos. Resultado: 419 comprobaciones, cero fallos."));
  c.push(caption("Tabla 3: batería de regresión v5"));
  c.push(makeTable(
    ["Suite", "Comprobaciones", "Qué vigila"],
    [
      ["qa-credits.sh", "83 (65 + 15 nuevas)", "Todo lo anterior + la sección 8 de no-reembolso: reversión automática exacta, saldo negativo que bloquea, fila del libro, idempotencia del doble aviso, recuperación al recargar y cuerpo estricto del modo refund."],
      ["qa-pentest.sh", "139 (121 + 18 nuevas)", "Las 121 permanentes + la sección X: homoglifos, coerción de tipos, reembolsos forjados e higiene de la cookie de sesión."],
      ["qa-oidc.sh", "64", "Autorización, PKCE, replay de códigos, redirect_uri, canje y userinfo — incluidos los claims credits/credits_cents."],
      ["qa-email-send.sh", "53", "Envío del grupo con claves atma_, configuración cifrada y límites."],
      ["qa-profile.sh", "36", "Perfil, avatar y foto con URLs firmadas."],
      ["qa-2fa.sh", "44", "TOTP, códigos de recuperación y bloqueo por intentos."],
    ],
    [20, 18, 62]
  ));

  // ══ 6. Recomendaciones restantes ══════════════════════════════════════════
  c.push(h1("6. Recomendaciones restantes"));
  c.push(body("De las cuatro recomendaciones abiertas de la v4, la R1 queda CERRADA en esta pasada (implementada, no solo recomendada). Quedan tres, ninguna relacionada con reembolsos."));
  c.push(caption("Tabla 4: recomendaciones abiertas (post-v5)"));
  c.push(makeTable(
    ["R", "Tema", "Detalle y camino sugerido"],
    [
      ["R2", "Pago múltiple de la misma preferencia", "Un enlace de preferencia MP puede pagarse más de una vez; la verificación acredita el primer approved y el segundo pago quedaría sin abonar (caso de soporte, no de robo). Camino: libro por payment-id (una fila de abono por pago aprobado de la misma external_reference, sumando nets) — conviene diseñarlo junto al libro de reversión ya existente."],
      ["R3", "Límite de recarga por IP", "El límite de recargas (5 cada 10 min) es por IP: una oficina bajo NAT comparte cuota. Camino: limitar por usuario+IP cuando el volumen lo justifique; hoy el techo es suficiente."],
      ["R4", "Historial y vista admin de créditos", "El historial del panel devuelve las últimas 50 transacciones sin paginación, y el staff no tiene vista de los saldos y movimientos del grupo (hoy solo la BD). Camino: paginación cursor y una pestaña admin de solo lectura cuando el volumen lo pida — útil también para auditar las reversiones."],
    ],
    [7, 22, 71]
  ));

  // ══ 7. Conclusión ═════════════════════════════════════════════════════════
  c.push(h1("7. Conclusión"));
  c.push(body([
    r("La política de no-reembolso convierte una decisión de negocio en una propiedad mecánica del sistema: "),
    r("el dinero y los créditos nunca pueden estar desacoplados", { bold: true }),
    r(". Si MercadoPago dice que el dinero volvió — porque el comprador lo disputó, porque el banco lo cargó de vuelta o porque el dueño lo devolvió desde su panel — los créditos vuelven con él, en la misma transacción del libro, una sola vez, sin guardia de fondos a propósito y sin que exista ninguna puerta manual que alguien pueda abrir por error. El usuario que pierde sus créditos por una reversión ve exactamente qué pasó en su panel y recupera el camino normal recargando de nuevo; el grupo no puede quedar en pérdida por un reembolso ni hoy ni después de cualquier cambio futuro que toque el webhook, porque la regresión de la sección 8 lo vigila en cada batería."),
  ]));
  c.push(body([
    r("El barrido transversal cierra las categorías que faltaban: la identidad no se puede falsear con Unicode, los tipos no se pueden confundir, los reembolsos no se pueden forjar y la cookie de sesión lleva sus tres banderas. El hallazgo H5 deja además una regla nueva para el método: "),
    r("el instrumental de auditoría es también superficie a auditar", { bold: true }),
    r(" — un script con un bug silencioso puede invalidar sin ruido medio día de verdes. El módulo queda "),
    r("APTO", { bold: true }),
    r(" para seguir creciendo sobre él."),
  ]));

  return c;
};
