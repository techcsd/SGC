# Release 1.231.0 (ronda EB F3: conteo físico por ubicación)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, PROMPT-158 F3)
- Qué cambia: ver `release-notes.json` web.1.231.0. Migración: `2026-11-28-eb-f3-conteo-ubicacion` (columna `conteos_inventario.ubicacion_id` NULL + trigger de validación + `conteo_fisico_abrir/guardar/detalle/aplicar` reemplazadas; la firma vieja de 2 args de `abrir` se elimina para no dejar overload ambiguo; reversa registrada sin ejecutar). Edge: odoo-sync (el ajuste se publica en la ubicación contada).
- Qué se probó: build OK; ng test 518 OK; verify-i18n 0 fallos; test:edge 565 OK; deno check de `odoo-sync/documentos.ts`; migración aplicada en dev con ledger; prueba de extremo a extremo en dev como admin AUTENTICADO con rollback forzado: un almacén con 2 ubicaciones rechaza abrir sin elegir, abrir con ubicación crea y reanuda el mismo borrador, el teórico sale de `stock_por_ubicacion` (10), aplicar 7 mueve el stock del almacén solo -3 (1000 a 997), deshacer lo restaura (1000), un almacén sin subdivisiones abre igual que antes y queda un solo overload de `abrir`.
- NO probado: el selector en navegador y la publicación real del ajuste en una sub-ubicación de Odoo (el Odoo real no tiene ubicaciones hijas; no se escribe en él). Sin subdivisiones el comportamiento es idéntico al anterior.
- Versión de origen: 1.230.0
- Resultado: OK con reservas (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «haz el conteo por ubicación».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
