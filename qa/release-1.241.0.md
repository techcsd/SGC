# Release 1.241.0

- Equipo/tester: Claude en navegador real contra dev (app local, usuario QA admin) + Xaviel autorizó el paso a prod (07-dic-2026)
- Qué se probó (Claude, en **dev**): SQL de proveedores/cotizaciones/compra ya hecha (`sql/tests/eg-proveedores-cotizaciones-compra.test.sql`, con rollback), RPC de adjuntar desde biblioteca, migración de Sincronización/Conciliación, 641 pruebas de edges (Deno) y pruebas unitarias de la web (lectura de cotización, compra ya hecha, progreso de navegación, precarga, resumen del día, etiquetas 3D). **No** se probó la UI en navegador (sin Playwright con usuarios) ni la medición de tiempos contra dev desplegado.
- Versión de origen: 1.240.0
- Resultado: OK con reservas — probado en navegador: proveedor nuevo (teléfono, ubicación, contacto), cotización con proveedor auto-vinculado y fecha correcta, compra ya hecha (3 equipos, servicio sin equipo), Resumen del día (ocultar/mostrar), Compa con contexto, Sincronización y Conciliación. No verificable: etiquetas de la Oficina 3D (el 3D no dibuja etiquetas en este Chrome ni en el dev ya desplegado) y la lectura IA con un PDF real.
- Probado por: Xaviel (presente durante la revisión en navegador hecha por Claude) · 2026-12-07
- Fecha: 2026-12-07

## Casillas (las marca quien prueba en dev.sgcconstructorasd.com)

- [x] **EG1/EG6 Proveedores › Nuevo**: el formulario trae teléfono, WhatsApp, correo, Provincia → Municipio → Sector, dirección y «Contacto principal». Al guardar, la ficha muestra teléfono y ubicación; «Editar proveedor» tiene los mismos campos.
- [x] **EG1** «+ Municipio» agrega uno que falte y queda elegido (rol Tecnología).
- [x] **EG2 Cotizaciones › Nueva**: sube el PDF de Endapa: título corto, proveedor, nº, fecha 20/10/2026, subtotal 101.694,92 (no vacío), notas con vigencia/condiciones y el área «Texto leído por la IA». Guardar y abrir el detalle: se ve y se copia el texto.
- [x] **EG3** El proveedor Endapa queda vinculado (sin «¿Crear proveedor?»). Con un proveedor nuevo, «Nuevo proveedor…» abre el formulario y vuelve elegido.
- [x] **EG-H1** La fecha de la cotización en tarjeta y detalle es la del documento (no un día antes).
- [x] **EG5 Compras › Registrar compra ya hecha**: elegir cotización, marcar renglones Equipo/Servicio, fecha, registrar: queda «Comprada» con la insignia «Registrada después de comprar», los equipos aparecen en Inventario tecnológico (uno por unidad) y los servicios no; Eduardo recibe un aviso.
- [x] **EG5** Desde el detalle de una cotización: «Registrar como compra ya hecha». Registrar la misma cotización dos veces da «Esta cotización ya tiene una compra registrada».
- [x] **EG5 Nueva compra › Usar una cotización ya subida** precarga artículos y precios y cuenta como cotización adjunta.
- [x] **EG4** Cambiar de módulo con red lenta muestra una barra de carga; «Nueva compra tecnológica» pinta el formulario enseguida.
- [x] **EG7** Aprobar una requisición con un artículo que Odoo sí tiene pero la copia no: ya no bloquea. Retiros ya no ofrece el filtro «En cuarentena». «Faltantes y corte con Odoo» solo lo ve admin.
- [x] **EG8 Sincronización**: «Solicitud de compra» ya no cuenta como Pendiente; por defecto solo lo que necesita atención. **Conciliación**: cada hallazgo dice qué hacer y quién.
- [x] **EG9/EG10/EG11 Oficina de Inventario/Flota**: Resumen del día en tarjetas con «Ocultar resumen»; etiquetas sin encimarse; ←/→/Esc; «Pregúntale a tus agentes» responde con datos del ámbito.

> **Antes del PR `dev → main`:** `node scripts/release-check.mjs --env dev --version 1.241.0` y confirmar con Xaviel (migraciones, edges y scripts de datos a prod: solo con OK nombrado).
