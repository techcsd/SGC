# Release 1.244.0

- Equipo/tester: Claude (por encargo de Xaviel) — navegador real (Playwright, servidor local contra dev, usuario QA admin) + pruebas automáticas
- Qué se probó: 676 pruebas unitarias, 24 de guardianes, 6 de Deno (herramientas de Odoo), `tsc` y `ng build`; migraciones `eh2`, `eh5`, `eh9` aplicadas a dev (los SQL de `sql/tests/` no se corrieron).
- Versión de origen: 1.243.0
- Resultado: OK en lo probado por Claude (marcado abajo); lo no marcado sigue pendiente de ojo humano
- Probado por: Claude 2026-12-08 (por encargo de Xaviel); Xaviel pendiente
- Fecha: 2026-12-08

## Casillas

- [x] **Tecnología › Oficina de agentes**: el chip pasa de «Conectando…» a «En vivo»; cada agente con job muestra «Última corrida en el servidor»; «Ejecutar ahora» funciona en Capataz/Soporte/Auditor y los de ámbito, y los demás dicen «Corre solo en el servidor».
- [x] **Oficina 3D / Resumen del día**: dos columnas, contadores, Bajo mínimo agrupado («RADIO BAOFENG — N almacenes») y grupos de Flota con títulos en plural.
- [ ] **Cotizaciones › Nueva**: al subir un PDF aparece «Leyendo la cotización…» y Guardar está desactivado hasta terminar; Proveedor es un select de registrados con «Otro proveedor».
- [x] **Cotizaciones › detalle › «Crear compra con esta cotización»** abre Nueva compra con artículos, ITBIS y condiciones cargados.
- [ ] **Proveedores › Ubicación**: Santo Domingo Oeste muestra sectores; «+ Sector» funciona.
- [x] **Inventario › Grupos de almacenes** se ve ordenado.
- [ ] Compa: «¿cómo va la OC-202612-0010?» responde con el estado de Odoo.
- [ ] **Soporte › Mi reporte**: «Editar mi reporte» aparece solo si está abierto y sin tomar; guarda y muestra «Editado». Admin › Reportes: «Marcar como duplicado de…» lo cierra enlazado.
- [x] **Oficina de agentes › Pregúntale**: dos preguntas seguidas quedan en la misma conversación; una acción preparada sale como tarjeta con «Revisar». En la oficina del Sistema aparece «Darle una tarea al Ingeniero».
- [ ] **Inventario**: en los selectores de almacén solo Bodega Central dice «Central» (migración eh-h2, dev).
- [ ] Compa (conector): «busca la OC-202612-0010» y «prepara cambiar su fecha de entrega» deja un borrador.

## Detalle de lo probado por Claude (dev)
- Oficina de Inventario y Flota en navegador: chip «En vivo», nota del servidor, contadores, grupos (Flota: Combustible), dos columnas; Compa respondió en conversación (la oficina de Tecnología/Sistema y el chip en estado «Sin conexión» no se recorrieron).
- Cotizaciones › Nueva: select de proveedor. Detalle → «Crear compra con esta cotización»: cargó título, artículos, justificación con proveedor/vigencia y avisó del borrador.
- SQL: los 6 tests de sql/tests (eh2, eh5, eh7, eh9, eh-h2) pasan en dev; EH7a probado de punta a punta en dev (editar, no editar si lo tomaron, marcar duplicado).
- No probado en navegador: subir un PDF real (lectura IA), Soporte › Mi reporte, Admin › Reportes › duplicado, sectores en el formulario de proveedor, tools del conector (OC).
