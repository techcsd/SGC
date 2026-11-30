# Release 1.238.0
- Equipo/tester: Claude Code (sesión de la ronda EC3, #204) con instrucción de Xaviel
- Qué cambia: ver `release-notes.json` web.1.238.0 — Tecnología › Conciliación con Odoo: botón «Justificar» por hallazgo abierto. Migración `sql/2026-11-30-ec3-discrepancias-justificadas.sql` (tabla + 2 RPC + `odoo_conciliar_registrar` que salta lo justificado), con reversa. Informe `docs/ODOO-OBSERVACION-INFORME.md` con el plan de cierre de #204.
- Qué se probó (dev, usuario QA de Tecnología):
  - SQL con rollback: justificar deja el hallazgo resuelto y una corrida del conciliador (como service_role) NO lo reabre; motivo corto → 22023; «quitar justificación» → la siguiente corrida lo reabre.
  - Navegador (Chromium y Firefox) con un hallazgo sembrado en dev: motivo corto deshabilita el botón, motivo válido lo justifica (200), queda «Resuelto» y sigue así tras recargar. Datos de prueba borrados al terminar.
  - Build con todos los guards; verify-i18n 0 fallos.
- Versión de origen (si se prueba una actualización): 1.237.0
- Resultado: OK
- Fecha: 2026-11-30
- OK: Xaviel pidió trabajar #204 para cumplir la meta («vamos a trabajar eso para que mejore y cumplamos con la meta») 2026-11-30
- [x] Build y tests
- [x] Justificar un hallazgo — SQL con rollback y navegador Chromium + Firefox
- [ ] Justificar los hallazgos reales de prod (17 «fuera de canal», 6 huérfanos): falta que Xaviel confirme la causa
Probado por: Claude Code (sesión asistida, ronda EC3) · 2026-11-30
