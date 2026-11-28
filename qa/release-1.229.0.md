# Release 1.229.0 (ronda EB F3: ubicación en entradas y requisiciones)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, PROMPT-158 F3)
- Qué cambia: ver `release-notes.json` web.1.229.0. Migración: `2026-11-28-eb-f3-ubicacion-destino-entrada` (aditiva: columna NULL + trigger de validación; reversa registrada sin ejecutar). Edge: odoo-sync (la recepción libre entra a la ubicación elegida). Requisición: fija la ubicación de origen en el conduce que genera (columna de 1.228.0).
- Qué se probó: build OK; ng test 518 OK; verify-i18n 0 fallos; deno check de `odoo-sync/documentos.ts`; migración aplicada en dev con ledger; trigger probado en dev como admin AUTENTICADO con rollback forzado (actualiza ok, ubicación de otra bodega rechazada, sin eventos nuevos en el outbox).
- NO probado: selectores en navegador (ninguna bodega tiene subdivisiones, no se muestran hoy) ni un picking real hacia/desde una sub-ubicación (no hay hijas en el Odoo real; no se escribe en él). Con 0 subdivisiones el comportamiento es idéntico al anterior (columnas NULL).
- Fuera de alcance, con motivo: CONTEO (ajustar el stock local del almacén completo con una sola sub-ubicación sería incorrecto; ver docs/EB-BACKLOG.md).
- Versión de origen: 1.228.0
- Resultado: OK con reservas (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «haz el resto de F3: entrada, conteo y requisición».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
