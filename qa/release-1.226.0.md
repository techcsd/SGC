# Release 1.226.0 (ronda EB: Imprimir/Descargar conduce, descarga de fotos, cobertura de requisición, ubicaciones de almacén, cola Odoo, correos en espera, anular con outbox, Borradores de Claude)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, PROMPT-158 F2/F3/F5/F6)
- Qué cambia: ver `release-notes.json` web.1.226.0. Migraciones: `2026-11-28-eb-cola-odoo-slo-alerta`, `2026-11-28-eb-ubicaciones`, `2026-11-28-eb-cuarentena-deprecacion`, `2026-11-28-eb-correos-en-espera`, `2026-11-28-eb-anular-conduce-outbox` (todas aditivas, con reversa registrada sin ejecutar). Edges: odoo-api, odoo-sync, odoo-conciliar, notificar-solicitud, correos-reintentar (nueva).
- Qué se probó: ng test 495 OK; verify-i18n 0 fallos; deno test de `_shared/odoo-*` y `resend-cuota`; migraciones aplicadas en dev con ledger; prueba en dev con rollback forzado (aviso único de correos en espera; anular conduce cancela el evento del outbox; ubicaciones: sin subdivisiones = 1 fila, con 3 = suma); lectura real de las 16 bodegas de Odoo (solo lectura): ninguna tiene ubicaciones hijas, así que el stock no cambia en prod.
- NO probado por Claude: navegador real (Imprimir/Descargar PDF, lightbox) y la creación real de un picking en Odoo (staging no disponible; no se escribe en el Odoo real).
- Versión de origen: 1.225.2
- Resultado: OK con reservas (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «haz todo lo pendiente… envíalo a dev, pruébalo y luego envíalo a prod. Tienes mi OK y mi --yes».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
