# Release 1.245.6 — Stock sin almacenes desactivados (16-dic-2026)

- Equipo/tester: Claude (diagnóstico en el navegador de Xaviel sobre prod + pruebas automáticas)
- Qué se probó ya (por Claude): comparación SGC vs Odoo en prod; reproducido el sobreconteo (CSD-01-007: 1,437 vs 1,377 de Odoo); spec de soloReales y de paginación; build y guardianes vía release-check. Data-fixes de prod aplicados el 16-dic (reactivar ALM-016/OFI-001; poner en 0 el stock de «Monterezzo (fusionado)»).
- Versión de origen: 1.245.5
- Resultado: pruebas automáticas OK; verificación en pantalla de prod tras el deploy (ver HANDOFF)
- Probado por: Claude · aceptación de Xaviel por instrucción directa («i agree with all, do it») · 2026-12-16
- Fecha: 2026-12-16

## Casillas

- [x] **Inventario-artículos** «Stock actual» de CSD-01-007 = Odoo y no suma almacenes desactivados. _(spec + reproducción en prod)_
- [x] **Inventario-revision-odoo** El aviso de productos archivados está corregido (es/en/ht). _(verify-i18n OK)_
