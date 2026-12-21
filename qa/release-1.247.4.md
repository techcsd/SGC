# Release 1.247.4 — Hotfix combustible desde la web (21-dic-2026)

- Equipo/tester: Claude (build local)
- Versión de origen: 1.247.3
- Resultado: PARCIAL — falta registrar una echada real desde la web
- Probado por: Claude · 2026-12-21
- Fecha: 2026-12-21

- [x] **Migración** `sql/2026-12-18-el1-combustible-una-sola-version.sql` aplicada en dev y prod; `registrar_combustible_app` tiene UNA versión (26 args) y `sql/tests/el1-combustible-una-sola-version.test.sql` pasa en ambos. _(Claude)_
- [ ] Registrar una echada (`es_prueba`) desde /flota/combustible en la web: se guarda sin error.
- [ ] Registrar una echada desde la app móvil: sigue funcionando.
- [ ] Flota da permiso de registro retroactivo a las 2 echadas del 15-dic (Kia L473027 8.89 gal RD$2,862.20; Manitou MT-X1840 10 gal RD$3,221.00).
