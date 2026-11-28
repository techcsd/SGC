# Release 1.227.0 (ronda EB F8: Oficina de Agentes 3D, pausa por agente, arreglo de la reversión automática)
- Equipo/tester: Claude Code (sesión asistida, ronda EB, PROMPT-158 F8)
- Qué cambia: ver `release-notes.json` web.1.227.0. Migraciones: `2026-11-28-eb-f8-oficina3d-pausa-agente`, `2026-11-28-eb-f8-oficina3d-auditoria` (aditivas, con reversa registrada sin ejecutar). Edges: agente-vigia, agente-capataz, agente-soporte, agente-auditor, agente-cronista, agente-ingeniero-cola (leen la pausa por agente). Workflow `agente-promocion.yml` corregido (paso de reversión).
- Qué se probó: ng test 518 OK; verify-i18n 0 fallos; build OK; e2e `qa/e2e/oficina-3d.spec.ts` 4/4 contra dev (reportado por el agente de F8, con login temporal por enlace mágico); migraciones y 6 edges aplicados en dev con ledger; pausa por agente verificada por RPC en dev (pausar uno no pausa a los demás).
- NO probado: rendimiento a 60 fps en un portátil real; el workflow corregido de reversión en GitHub Actions (solo se validó por RPC en dev; la parte `git revert` no se ejecutó); G1 y G2 comparten agente (pausar uno pausa ambos); `agente-guardian.yml` no lee la pausa por agente.
- Versión de origen: 1.226.0
- Resultado: OK con reservas (autorizado por Xaviel a ir a prod sin su presencia)
- Fecha: 2026-11-28
**OK de Xaviel** 2026-11-28: «mergea #327 a dev y pruébalo ahí, si todo sale bien. envia a prod».
- [x] Build y tests
Probado por: Claude Code (sesión asistida) · 2026-11-28
