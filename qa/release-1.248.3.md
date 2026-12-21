# Release 1.248.3 — EL7: regresiones de la app + últimas sobrecargas (21-dic-2026)

- Equipo/tester: Claude (dev y prod)
- Versión de origen: 1.248.2
- Resultado: PARCIAL — migración y pruebas estructurales OK; falta probar un guardado real desde la app
- Probado por: Claude · 2026-12-21
- Fecha: 2026-12-21

- [x] Migración `sql/2026-12-21-el7-app-regresiones-y-sobrecargas.sql` (preparada por la sesión de csd-app, PR csd-app #277) aplicada en dev y prod; sus guardas de hash coincidieron en ambos.
- [x] `sql/tests/el7-app-regresiones-y-sobrecargas.test.sql` pasa en dev y prod: 1 versión por función, parámetros viejos siguen resolviendo, `es_aproximada` y la traza `unidad_capturada`/`factor_aplicado` presentes.
- [x] `audit-sin-sobrecargas` pasa en dev y prod con excepciones vacías (web + app).
- [ ] Desde la app: guardar una bitácora con una actividad aproximada y una salida con unidad capturada; comprobar que se guardan (columnas `es_aproximada`, `unidad_capturada`, `factor_aplicado`).
- [ ] Desde la app: crear un conduce con firma y despachante, y un conduce a un almacén destino; avisar a un módulo.
