# Release 1.230.0 (ronda EB F3: devolución a proveedor y existencias por ubicación)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, PROMPT-158 F3)
- Qué cambia: ver `release-notes.json` web.1.230.0. Sin migraciones. Edges: odoo-api (existencias y emisión por ubicación, opcional), odoo-sync (devolución a proveedor → ubicación de Proveedores).
- Qué se probó: build OK; ng test OK; verify-i18n 0 fallos; `npm run test:edge` 565 OK (3 pruebas nuevas: la validación consulta la ubicación elegida y no la del almacén, una ubicación de otro almacén/inactiva se rechaza, `ubicacion_origen_id` es opcional y uuid); deno check de `odoo-sync/salidas.ts`.
- NO probado: la devolución a proveedor contra el Odoo real (no se escribe en él; la ubicación de Proveedores se busca por `usage=supplier`, igual que las recepciones libres que ya funcionan) ni existencias por una sub-ubicación real (el Odoo real no tiene hijas). Sin elección de ubicación el comportamiento es idéntico al anterior.
- Conteo por ubicación sigue fuera (ver docs/EB-BACKLOG.md).
- Versión de origen: 1.229.0
- Resultado: OK con reservas (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «haz lo que falta de F3 y actualiza el HANDOFF».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
