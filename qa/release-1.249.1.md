# Release 1.249.1 — interruptor «solo artículos de Odoo» (22-dic-2026)

- Equipo/tester: Xaviel (probó en el navegador la 1.249.0) + Claude
- Versión de origen: 1.249.0
- Resultado: OK
- Probado por: Xaviel · 2026-12-22
- Fecha: 2026-12-22

## Hecho y verificado
- [x] Revisión previa en prod (solo SELECT): 919 artículos activos, 0 sin producto de Odoo; 0 usados en 90 días sin vínculo.
- [x] `em16b` aplicada en dev y prod, registrada en el ledger; `solo_articulos_odoo()` devuelve true.
- [x] Reversa: `sql/_reversa/2026-12-22-em16b-encender-solo-articulos-odoo.reversa.sql`.
