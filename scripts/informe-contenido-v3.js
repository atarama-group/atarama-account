// Contenido del informe v3 — tercera auditoría del día, foco en el módulo de
// PAGOS (MercadoPago centralizado) recién incorporado, más regresión completa.
// Datos reales de la sesión: hallazgos H1-H3 corregidos, pentest ampliado con
// la sección PM, suite de pagos ampliada y batería completa re-ejecutada.
module.exports.build = ({ h1, h2, body, r, caption, makeTable }) => {
  const c = [];

  // ══ 1. Resumen ejecutivo ══════════════════════════════════════════════════
  c.push(h1("1. Resumen ejecutivo"));
  c.push(body([
    r("Esta tercera auditoría del 13 de noviembre de 2026 se dispara por un motivo concreto: el sistema estrenó ese mismo día el "),
    r("módulo de pagos centralizado con MercadoPago", { bold: true }),
    r(" (las apps hermanas cobran en dólares con una clave atpa_ contra POST /api/payments). Cuando lo nuevo toca dinero, se audita antes de dormir: relectura ofensiva de todo el código del módulo y de sus primitivas, y ampliación del pentest permanente con una sección específica de pagos."),
  ]));
  c.push(body([
    r("La relectura encontró "),
    r("un bug real que habría rechazado cobros legítimos", { bold: true }),
    r(": la validación de «máximo 2 decimales» comparaba con exactitud binaria, y 19.99×100 da en coma flotante 1998.9999999999998 — así que un importe perfectamente válido como 19.99 era rechazado con 400 mientras 49.99 pasaba. Un fallo intermitente según el valor, el peor tipo en una ruta de dinero. Se corrigió validando en céntimos redondeados con tolerancia, con casos de regresión permanentes en dos suites."),
  ]));
  c.push(body([
    r("La auditoría de integridad encontró además un segundo incidente, con una causa raíz instructiva: el endpoint de enlace de prueba del owner "),
    r("nunca llegó a entrar en el repositorio", { bold: true }),
    r(" — ni en el historial ni en el remoto. La investigación trazó el origen al .gitignore del proyecto, que contenía el patrón «test» sin anclar: ignoraba cualquier ruta llamada test en cualquier nivel, incluida src/app/api/admin/payments/test/route.ts. El archivo nació fuera del control de versiones y cada commit lo omitió en silencio; el mecanismo de checkpoint del entorno no perdió nada, simplemente no podía trackear lo que git excluía. En un despliegue limpio desde el repositorio, el botón de prueba del owner habría devuelto 404."),
  ]));
  c.push(body([
    r("Con los fixes aplicados, el pentest queda ampliado de 87 a "),
    r("108 ataques reales, todos rechazados", { bold: true }),
    r(": la nueva sección PM ataca la clave de cobro por sus cuatro lados (uso cruzado con la clave de email, truncado, revocación, roles que no deben tocar dinero), los importes por sus extremos (1e999, negativos, cambio de divisa por campo extra, javascript: en URLs de retorno) y la exfiltración del token de la cuenta de cobro. La suite funcional de pagos creció a 49 comprobaciones y las seis suites del repositorio terminan en verde."),
  ]));
  c.push(body([
    r("Veredicto: "),
    r("APTO para producción, con los cinco hallazgos corregidos y verificados", { bold: true }),
    r(". El dinero pasa por caminos que no ceden: la clave de cobro no sirve para nada más que cobrar, el importe no se puede manipular, la divisa no se puede cambiar, el token de MercadoPago no sale del servidor ni filtrado en errores, y revocar la app mata el cobro al instante."),
  ]));

  // ══ 2. Alcance y método ═══════════════════════════════════════════════════
  c.push(h1("2. Alcance y método"));
  c.push(h2("2.1 Qué se auditó y cómo"));
  c.push(body("El foco principal fue la superficie de pagos completa: la especificación del proveedor (lib/payments/providers.ts), las claves de cobro (appkeys.ts), la configuración cifrada con su fallback al entorno (config.ts), el cliente de MercadoPago (payments.ts), el endpoint público (POST /api/payments), los tres endpoints de administración (configuración, listado de claves, enlace de prueba) y el alta/revocación de apps que nace con su clave de cobro. Cada archivo se releyó preguntando no «¿funciona?» sino «¿cómo lo rompo y cuesta dinero?»."));
  c.push(body("Junto al módulo se re-examinaron las tres primitivas sobre las que descansa: el limitador de peticiones (store en memoria por proceso, Redis opcional vía REST), el cifrado en reposo de secretos (AES-256-GCM con clave derivada de AUTH_SECRET por scrypt) y el guard único de endpoints (parseo con tope de 64 KB por bytes, errores genéricos, throttle por cuenta). El pentest permanente se ejecutó entero contra la build standalone de producción local, con las IPs del atacante rotadas en cada petición."));
  c.push(h2("2.2 Transparencia sobre el proceso"));
  c.push(body([
    r("Dos notas de honestidad. Primera: el bug de coma flotante no lo atrapó el pentest original porque la suite usaba importes «amables» (5, 10, 25) — se añadió el 19.99 como caso de regresión permanente para que no vuelva. Segunda: el incidente del endpoint ausente se detectó de forma humana (un intento de edición fallido), y la investigación inicial lo atribuyó al checkpoint del entorno; la evidencia posterior — "),
    r("el archivo ignorado desde su nacimiento por el patrón «test» del .gitignore", { bold: true }),
    r(" — corrigió el diagnóstico, y de ahí salieron el hallazgo H5 y la recomendación de trazabilidad de la sección 6."),
  ]));

  // ══ 3. Hallazgos y correcciones ═══════════════════════════════════════════
  c.push(h1("3. Hallazgos y correcciones"));
  c.push(body("Cinco hallazgos, todos corregidos y verificados en la misma sesión. Ninguno fue explotable por un atacante para robar dinero; el primero era un error funcional que rechazaba cobros válidos — en una plataforma de cobros un error de disponibilidad es también un incidente de negocio — y el segundo habría dejado un endpoint muerto en cualquier despliegue limpio desde el repositorio."));
  c.push(caption("Tabla 1: hallazgos de la auditoría v3"));
  c.push(makeTable(
    ["ID", "Gravedad", "Hallazgo", "Corrección y verificación"],
    [
      ["H1", "Media (impacto en cobros)", "La regla de «máximo 2 decimales» en POST /api/payments comparaba Math.round(monto×100) con el producto exacto: 19.99×100 = 1998.9999999999998 en binario y el importe era rechazado con 400. Reproducido por código (19.99 falla, 49.99 pasa) antes de tocar el servidor.", "Validación en céntimos redondeados con tolerancia de 1e-6 (el ruido double queda muy por debajo y cualquier tercero decimal cae fuera). Casos de regresión 19.99 y 2.99 añadidos a qa-payments.sh y al pentest (PM12)."],
      ["H2", "Alta (integridad de despliegue)", "src/app/api/admin/payments/test/route.ts no estaba en el historial ni en origin/main: el endpoint de prueba del owner era inexistente para git desde su nacimiento. Un despliegue limpio desde el repositorio habría levantado sin él (404 en el botón de prueba).", "Recreado desde el diseño original con endurecimiento adicional (descripción no vacía y misma regla de céntimos). La build y las suites lo ejercitan de nuevo; verificado contra origin/main tras el push."],
      ["H3", "Baja (higiene de pruebas)", "Si una ejecución de qa-payments.sh moría a mitad de la sección de fallback, el .env copiado dentro del standalone quedaba con tokens de prueba y las aserciones 503/502 de ejecuciones siguientes dejaban de ser deterministas.", "La pre-limpieza de la suite elimina ahora las líneas de proveedores (MERCADOPAGO_ACCESS_TOKEN y alias, RESEND_API_KEY, BREVO_API_KEY) del .env del standalone antes de arrancar."],
      ["H4", "Baja (higiene de pruebas)", "La pre-limpieza del pentest borraba la app y su clave de email homónimas pero no su clave de COBRO (tabla nueva de la feature): el re-registro del día chocaba con P2002 — «Ya existe una app (o clave) con ese nombre» — y cascaba 30 pruebas de las fases B y C.", "La pre-limpieza cubre ahora las TRES tablas (emailAppKey, paymentAppKey, oidcClient) para ambos nombres de prueba, y limpia la configuración de MercadoPago de la BD de QA."],
      ["H5", "Media (causa raíz de H2)", "El .gitignore contenía el patrón «test» sin anclar: ignoraba cualquier ruta llamada test en cualquier nivel del árbol. Fue la causa raíz del incidente H2 — el archivo de la ruta de pagos nació excluido del control de versiones.", "Patrón anclado a /test/ (solo el directorio de pruebas del primer nivel). Escaneo posterior con git ls-files -o -i: ningún otro archivo de src/, scripts/ o docs/ queda ignorado."],
    ],
    [7, 16, 44, 33]
  ));
  c.push(body("Lo que NO se encontró importa tanto como lo que sí: el token de la cuenta de cobro no aparece en ninguna respuesta ni en ningún mensaje de error (se enmascara en el panel y los errores del proveedor se truncan a 200 caracteres sin secretos); los tres roles sin permiso obtienen el mismo 403 en lectura y escritura, comprobado contra el rol fresco de la base de datos; el cuerpo es estricto y no acepta la divisa, el token ni ningún campo extra; y la verificación de claves sigue siendo por hash en índice único, sin comparaciones en memoria."));

  // ══ 4. La sección PM del pentest ══════════════════════════════════════════
  c.push(h1("4. La sección PM: 21 ataques al módulo de pagos"));
  c.push(body("El pentest permanente creció con una fase específica de pagos que simula cuatro perfiles de ataque: un atacante sin clave, un insider con una clave filtrada de otro subsistema, un rol del staff que quiere tocar dinero sin permiso, y una app legítima cuya clave acaba de morir. Cada prueba es una petición real contra la build de producción local; el resultado esperado es rechazo o degradación elegante."));
  c.push(caption("Tabla 2: ataques PM y resultado"));
  c.push(makeTable(
    ["Grupo", "Ataques (todos rechazados)"],
    [
      ["Claves de cobro (PM0-PM3)", "El alta entrega la clave una sola vez; cobro sin clave → 401; clave truncada → 401; la clave de EMAIL usada en el endpoint de COBRO → 401 (y viceversa en la suite funcional: los espacios de claves están separados)."],
      ["Roles y permisos (PM4-PM7)", "Usuario corriente leyendo la configuración de cobros → 403; soporte intentando ESCRIBIR credenciales → 403; admin creando el enlace de prueba → 403; soporte listando claves de cobro → 403. El rol se comprueba en base de datos, no en la cookie."],
      ["Manipulación de importes (PM8-PM12)", "1e999 (overflow del parseo JSON) → 400; importe negativo → 400; cambio de divisa por campo extra → 400 (cuerpo estricto); backUrl con javascript: → 400; y el 19.99 legítimo pasa el filtro (regresión de H1 vigilada)."],
      ["Exfiltración del token (PM13-PM18)", "Token malformado rechazado → 400; token válido guardado y el GET lo devuelve enmascarado, nunca crudo; cobro con token falso llega hasta MercadoPago y el error vuelve truncado, sin secretos; la configuración se puede borrar y restaurar."],
      ["Ciclo de vida (PM19-PM20)", "Revocar la app víctima → 200; su clave de cobro muere al instante → 401. La cascada de revocación cubre email y cobro en la misma transacción."],
    ],
    [24, 76]
  ));

  // ══ 5. La superficie de pagos, atacada y de pie ═══════════════════════════
  c.push(h1("5. La superficie de pagos, atacada y de pie"));
  c.push(body("Más allá de los ataques concretos, la revisión dejó por escrito por qué cada decisión de diseño del módulo resiste lo que le llega. La tabla 3 resume la defensa por capa, con el detalle suficiente para que una futura auditoría no parta de cero."));
  c.push(caption("Tabla 3: defensa por capa del módulo de pagos"));
  c.push(makeTable(
    ["Capa", "Decisión de diseño", "Qué impide"],
    [
      ["Claves", "atpa_ de 32 bytes; en BD solo hash SHA-256 y prefijo legible; se muestran una vez; verificación por índice único de hashes.", "Un dump de la BD no entrega claves válidas; la comparación no es tiempo-constante vulnerable; una clave filtrada se revoca en un clic y muere con la app."],
      ["Autorización", "POST /api/payments exige clave atpa_; la configuración del token es exclusiva del owner (rol fresco desde BD); la lectura es owner/admin.", "Un insider con rol bajo no toca credenciales; una app no elige con qué cuenta cobra (el token nunca viaja con la petición)."],
      ["Validación", "strictObject en zod; importe 0.50–100 000 en céntimos; descripción limpiada de saltos; URLs de retorno https; correo del pagador validado.", "Campos extra inyectados (divisa, from, token) caen con 400; errores de redondeo no colan importes de 3 decimales; javascript: no llega a MercadoPago."],
      ["Límites", "120/min por IP antes de la clave; 20/min y 300/h por clave después; 64 KB de cuerpo; timeout de 15 s al proveedor.", "Flood sin clave, ráfaga con clave robada y cuerpos gigantes quedan acotados; una app hermana nunca se queda colgada esperando al proveedor."],
      ["Secretos", "Token cifrado con AES-256-GCM (clave derivada de AUTH_SECRET); errores del proveedor truncados a 200 caracteres; historial sin secretos.", "Un dump de BD no entrega la cuenta de cobro; ni los errores ni el log filtran material sensible."],
      ["Ciclo de vida", "La app nace con su clave en la misma transacción; revocar la app revoca claves de email y cobro y los tokens OIDC juntos; lastUsedAt marca claves muertas.", "Una app retirada deja de poder cobrar en el mismo instante; las claves huérfanas se detectan por uso."],
      ["Fallback", "Si no hay token activo en BD (o quedó ilegible tras rotar AUTH_SECRET), se usa el del entorno (.env o variables del sistema); lo de la BD siempre gana; el panel lo muestra como estado separado.", "El servicio no queda en el suelo por una rotación de secreto ni exige tocar el panel para funcionar; sin duplicar secretos entre panel y entorno."],
    ],
    [12, 46, 42]
  ));

  // ══ 6. Verificación final y recomendaciones ═══════════════════════════════
  c.push(h1("6. Verificación final y recomendaciones"));
  c.push(h2("6.1 Estado al cierre"));
  c.push(body("Los cinco hallazgos quedaron corregidos y la batería completa del repositorio se re-ejecutó entera sobre la build standalone: las cinco suites funcionales (registro/2FA, correo a apps, perfil, pagos y OIDC) más el pentest ampliado terminan en verde en la misma sesión, y el resultado está empujado al repositorio. Las pruebas que vigilan los hallazgos son permanentes: si la regla de céntimos, la integridad del endpoint de prueba o la pre-limpieza de tres tablas se rompen de nuevo, lo sabrá la suite, no el owner."));
  c.push(h2("6.2 Recomendaciones (ninguna bloquea)"));
  c.push(caption("Tabla 4: recomendaciones para la siguiente iteración"));
  c.push(makeTable(
    ["Prioridad", "Recomendación", "Motivo"],
    [
      ["Media", "Auditar el .gitignore al añadir rutas nuevas de la app (git ls-files -o -i --exclude-standard): un patrón genérico sin anclar excluyó en silencio un endpoint completo.", "El incidente H2/H5 no fue del checkpoint sino del control de versiones; una comprobación de trazabilidad en el pre-lanzamiento detecta archivos nacidos fuera de git."],
      ["Media", "Webhook de MercadoPago (POST /api/payments/webhook) con firma verificada y estado de pago por preference id.", "Hoy la conciliación vive en external_reference y en la propia cuenta de MP; un webhook propio permitiría a Account exponer el estado del cobro a las apps sin que cada una consulte a MercadoPago."],
      ["Baja", "Evaluar Upstash Redis para el limitador si algún día hay más de una instancia.", "En una sola instancia el store en memoria es correcto; con réplicas, cada una tendría su contador y el límite real sería el suma de instancias (el store Redis ya existe en el código)."],
      ["Baja", "Métrica sobre lastUsedAt de las claves de cobro (alerta si una clave activa no cobra en N días o si cobra fuera de horario).", "Es el canal que ya existe para detectar claves muertas o uso anómalo sin añadir infraestructura."],
    ],
    [12, 44, 44]
  ));
  c.push(body("El sistema queda, en síntesis, como estaba el módulo de correo antes de él: un canal centralizado con una clave por app, secretos que no viajan ni se filtran, límites que degradan con elegancia y pruebas permanentes que atacan todo lo que se acaba de escribir. La diferencia es que ahora, además, lo que se ataca incluye dinero."));

  return c;
};
