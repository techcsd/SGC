# Release 1.233.0 (ronda EB F4: retiro de material dañado sin cuarentena; F7 verificado)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, PROMPT-158 F4/F7)
- Qué cambia: ver `release-notes.json` web.1.233.0. Migración: `2026-11-28-eb-f4-retiro-sin-cuarentena` (columna `retiros_material.sin_cuarentena` con default + `retiro_recibir` de 6 args con defaults, la de 4 se elimina para no dejar overload; `inventario_cuarentena_activa = false`; reversa registrada sin ejecutar). Edge: odoo-sync (un solo picking obra -> desecho/proveedor). Web: Retiros sin pestaña Cuarentena y con destino al recibir.
- Qué se probó: build OK; ng test 518 OK; verify-i18n 0 fallos; test:edge 568 OK (3 pruebas nuevas: descarte/devolución/reparación publican un solo picking desde la obra y son idempotentes, sin existencias = error explicado sin borrador huérfano, disposición inválida o sin obra vinculada no publican); migración aplicada en dev con ledger; prueba en dev como admin autenticado con rollback forzado: sin destino se rechaza, devolución/reparación sin proveedor se rechaza, destino inválido se rechaza, descarte deja `dispuesta` + `sin_cuarentena`, una segunda recepción se rechaza, `stock_cuarentena` no cambia.
- F7: EB2 (cédula sintética, dev) y EB4 (logo de empresa, dev) verificados y sin cambios de código; EB1 pendiente solo de dato. Ver docs/EB-F7-NOTAS.md.
- NO probado: la pantalla de Retiros en navegador y la publicación real del picking en Odoo (no se escribe en el Odoo real; hay 0 retiros reales pendientes de recibir en prod, los 2 existentes ya están dispuestos).
- Versión de origen: 1.232.0
- Resultado: OK con reservas (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «haz lo que falta de F4 y F7».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
