# Release 1.240.0

- Equipo/tester: Xaviel (dev.sgcconstructorasd.com)
- Qué se probó (Claude, en **dev** con datos `es_prueba`, todo con rollback): SQL de `aprobar_requisicion` (5 casos), `oc_actualizar` (10 casos), `dotacion_registrar_entrega` (9 casos) y destinatarios de correo (EF9); pruebas unitarias de la web (util de requisición, PDF de requisición, dotación) y de la puerta única de correos (Deno, 14 pruebas).
- Versión de origen: 1.239.1
- Resultado: OK — Xaviel probó en dev y confirmó que está bien (07-dic-2026, confirmación verbal en la sesión; sin detalle por casilla).
- Probado por: Xaviel · 2026-12-07
- Fecha: 2026-12-04

## Casillas (las marca quien prueba en dev.sgcconstructorasd.com)

- [x] **Requisiciones › Aprobar** (EF4): con un renglón «Del almacén» y stock parcial, la casilla «Enviar a compra lo que no alcance» sale **desmarcada**; el resumen dice «Se despacha / A compra / Queda pendiente»; al confirmar **no** aparece «solicitud de compra creada» ni enlace a Compras, y la requisición queda «por despachar».
- [x] Marcando la casilla, el faltante sí crea la solicitud de compra. Con un renglón en «Comprar», la casilla sale marcada y el flujo de siempre no cambia.
- [x] Un renglón sin artículo del catálogo en «Del almacén» (casilla desmarcada) se bloquea con «mapéalo al catálogo o márcalo como Comprar».
- [x] **Requisiciones › Imprimir / Descargar PDF** (EF6): con una requisición de 1 renglón y otra de ≥ 30 renglones; se ven obra, solicitante, renglones, observaciones y las 3 líneas de firma.
- [x] **Compras › Órdenes** (EF3): una OC en borrador (la que nace de «Comprar») muestra «Editar orden»; se cambia proveedor/renglón y se guarda con totales correctos. Una OC aprobada muestra por qué no se edita. Con la fuente Odoo, una OC publicada y en borrador en Odoo muestra «Cancelar y rehacer».
- [x] **RRHH › Dotación** (EF5): registrar una entrega con 3 artículos (cantidad y talla), imprimir el acta, ver «Todo lo entregado» con filtros y exportar a Excel, y «Pendiente de devolver» con un empleado inactivo. Entra con el rol Jefe de RRHH.
- [x] **Tecnología › Envíos automáticos**: aparece la tarjeta «Correos hoy».
- [x] **Correos** (EF9/EF10): crear una requisición en dev y confirmar que el correo sale solo a almacén/logística/compras/admin (en dev todo se redirige a Tecnología: revisar `notif_entregas` y `correo_uso`).
- [x] La app móvil 2.78.2 sigue aprobando requisiciones contra el servidor nuevo (llama con 7 argumentos; el faltante sigue yendo a compra por compatibilidad).

> **Antes del PR `dev → main`:** `node scripts/release-check.mjs --env dev --version 1.240.0` y que las migraciones `2026-12-04-ef3/ef4/ef5/ef9` estén en el ledger de dev (lo están). Para prod: migraciones + edges (`notificar-solicitud`, `notificar-version`, `notificar-*`, `correos-reintentar`, `check-*`, `incentivo-*`, `pagos-descargo-enviar`, `generar-informe-obra`, `resumen-semanal-operaciones`, `reporte-rendimiento-semanal`, `wa-recap`, `wa-seguimiento`) **solo con OK nombrado de Xaviel** y a la vez, porque las edges nuevas necesitan la tabla `correo_uso` y las reglas.
