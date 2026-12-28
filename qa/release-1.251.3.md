# Release 1.251.3 — Alquiler: operador de nuestro personal (28-dic-2026)

- Equipo/tester: Claude, contra dev
- Versión de origen: 1.251.2
- Resultado: OK en lo marcado; lo sin marcar no se probó
- Probado por: Claude · 2026-12-28
- Fecha: 2026-12-28

OK: Xaviel pidió el 2026-12-28 este arreglo como hotfix («suere, do all the stuff», respondiendo a «¿hago el arreglo permanente en SGC como hotfix?»).

## Verificado
- [x] `em27` en dev; `sql/tests/em27-alquiler-operador-propio.test.sql` pasa: un gestor asigna a un chofer, este ve su contrato sin ser gestor y no puede asignar (con reversión).
- [x] `npm run build` con todos los guardas.

## Sin probar (humano)
- [ ] Agregar un operador desde la pantalla del contrato.
- [ ] Entrar como un operador y confirmar que no ve los botones de gestión.
