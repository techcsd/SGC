# Release 1.241.0

- Equipo/tester: Xaviel (dev.sgcconstructorasd.com) — **pendiente de probar**
- Qué se probó (Claude, en **dev**): SQL de proveedores/cotizaciones/compra ya hecha (`sql/tests/eg-proveedores-cotizaciones-compra.test.sql`, con rollback), RPC de adjuntar desde biblioteca, migración de Sincronización/Conciliación, 641 pruebas de edges (Deno) y pruebas unitarias de la web (lectura de cotización, compra ya hecha, progreso de navegación, precarga, resumen del día, etiquetas 3D). **No** se probó la UI en navegador (sin Playwright con usuarios) ni la medición de tiempos contra dev desplegado.
- Versión de origen: 1.240.0
- Resultado: PENDIENTE
- Probado por:
- Fecha: 2026-12-07

## Casillas (las marca quien prueba en dev.sgcconstructorasd.com)

- [ ] **EG1/EG6 Proveedores › Nuevo**: el formulario trae teléfono, WhatsApp, correo, Provincia → Municipio → Sector, dirección y «Contacto principal». Al guardar, la ficha muestra teléfono y ubicación; «Editar proveedor» tiene los mismos campos.
- [ ] **EG1** «+ Municipio» agrega uno que falte y queda elegido (rol Tecnología).
- [ ] **EG2 Cotizaciones › Nueva**: sube el PDF de Endapa: título corto, proveedor, nº, fecha 20/10/2026, subtotal 101.694,92 (no vacío), notas con vigencia/condiciones y el área «Texto leído por la IA». Guardar y abrir el detalle: se ve y se copia el texto.
- [ ] **EG3** El proveedor Endapa queda vinculado (sin «¿Crear proveedor?»). Con un proveedor nuevo, «Nuevo proveedor…» abre el formulario y vuelve elegido.
- [ ] **EG-H1** La fecha de la cotización en tarjeta y detalle es la del documento (no un día antes).
- [ ] **EG5 Compras › Registrar compra ya hecha**: elegir cotización, marcar renglones Equipo/Servicio, fecha, registrar: queda «Comprada» con la insignia «Registrada después de comprar», los equipos aparecen en Inventario tecnológico (uno por unidad) y los servicios no; Eduardo recibe un aviso.
- [ ] **EG5** Desde el detalle de una cotización: «Registrar como compra ya hecha». Registrar la misma cotización dos veces da «Esta cotización ya tiene una compra registrada».
- [ ] **EG5 Nueva compra › Usar una cotización ya subida** precarga artículos y precios y cuenta como cotización adjunta.
- [ ] **EG4** Cambiar de módulo con red lenta muestra una barra de carga; «Nueva compra tecnológica» pinta el formulario enseguida.
- [ ] **EG7** Aprobar una requisición con un artículo que Odoo sí tiene pero la copia no: ya no bloquea. Retiros ya no ofrece el filtro «En cuarentena». «Faltantes y corte con Odoo» solo lo ve admin.
- [ ] **EG8 Sincronización**: «Solicitud de compra» ya no cuenta como Pendiente; por defecto solo lo que necesita atención. **Conciliación**: cada hallazgo dice qué hacer y quién.
- [ ] **EG9/EG10/EG11 Oficina de Inventario/Flota**: Resumen del día en tarjetas con «Ocultar resumen»; etiquetas sin encimarse; ←/→/Esc; «Pregúntale a tus agentes» responde con datos del ámbito.

> **Antes del PR `dev → main`:** `node scripts/release-check.mjs --env dev --version 1.241.0` y confirmar con Xaviel (migraciones, edges y scripts de datos a prod: solo con OK nombrado).
