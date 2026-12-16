# Release 1.245.5 — Stock actual completo (16-dic-2026)

- Equipo/tester: Claude (diagnóstico en el navegador de Xaviel sobre prod + pruebas automáticas)
- Qué se probó ya (por Claude): comparación SGC vs Odoo por almacén y artículo en prod (sin diferencias salvo PUNTAL negativo en Odoo); reproducido el bug en prod (CSD-03-027 muestra 0, la BD tiene 15; ODOO-261 muestra 0, la BD tiene 100); spec de paginación de StockService; build y guardianes vía release-check.
- Versión de origen: 1.245.4
- Resultado: pruebas automáticas OK; verificación en pantalla de prod tras el deploy (ver HANDOFF)
- Probado por: Claude · aceptación de Xaviel por instrucción directa («release #464 to main, i give my ok») · 2026-12-16
- Fecha: 2026-12-16

## Casillas

- [x] **Inventario-artículos** Artículos › «Stock actual» suma todos los almacenes reales (no se corta en 1,000 filas). _(spec de regresión + reproducción en prod)_
- [ ] **Dashboard / Reportes** KPIs de stock coinciden con Artículos. _(se confirma en prod tras el deploy)_
