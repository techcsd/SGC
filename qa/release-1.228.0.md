# Release 1.228.0 (ronda EB F3: ubicación de origen en el conduce)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, PROMPT-158 F3)
- Qué cambia: ver `release-notes.json` web.1.228.0. Migración: `2026-11-28-eb-f3-ubicacion-origen-salida` (aditiva: columna NULL + trigger de validación; reversa registrada sin ejecutar). Edge: odoo-sync (el paso A sale de la ubicación elegida).
- Qué se probó: build OK; ng test 518 OK; verify-i18n 0 fallos; deno check de `odoo-sync/salidas.ts`; migración aplicada en dev con ledger; trigger probado en dev con rollback forzado (misma bodega pasa, otra bodega rechaza, NULL pasa, ubicación inactiva rechaza).
- NO probado: el selector en navegador (ninguna bodega tiene subdivisiones, así que no se muestra hoy) y un picking real publicado desde una sub-ubicación (no hay ubicaciones hijas en el Odoo real; no se escribe en él). Con 0 subdivisiones el comportamiento es idéntico al anterior (columna NULL).
- Limitación conocida: la validación de existencias en vivo (`odoo-api`) sigue mirando el almacén completo; si la ubicación elegida no tiene stock, Odoo rechaza con `sin_stock` (error claro, sin duplicados).
- Versión de origen: 1.227.0
- Resultado: OK con reservas (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «hazlo todo… y sigue con F3».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
