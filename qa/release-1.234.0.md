# Release 1.234.0 (corrección: ubicación de obras en Homologación con Odoo)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, cierre)
- Qué cambia: ver `release-notes.json` web.1.234.0. Solo la pantalla de Tecnología › Homologación con Odoo (sección «Obras y su ubicación en Odoo»): una obra sin fila propia en `obra_ubicaciones` pero con almacén activo vinculado en Odoo se muestra «Vinculada» (con la nota «Es el almacén de la obra»). Sin migraciones ni edges.
- Motivo: verificado en prod y en Odoo (solo lectura) que las 14 obras reales tienen su almacén con ubicación en Odoo y que `odoo-sync` ya manda sus conduces ahí; la pantalla las marcaba como pendientes por error.
- Qué se probó: build OK; ng test 518 OK; verify-i18n 0 fallos.
- NO probado: navegador (cambio de presentación).
- Versión de origen: 1.233.0
- Resultado: OK (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «no te detengas hasta que termines todo lo que falta, no dejes nada pendiente».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
