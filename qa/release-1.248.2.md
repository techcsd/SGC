# Release 1.248.2 — EL6: una sola versión de 5 funciones de la app móvil (21-dic-2026)

- Equipo/tester: Claude (dev y prod)
- Versión de origen: 1.248.1
- Resultado: OK — solo SQL + guardián; sin cambios de pantalla
- Probado por: Claude · 2026-12-21
- Fecha: 2026-12-21

- [x] Migración `sql/2026-12-21-el6-una-sola-version-app-movil.sql` aplicada en dev y prod (una transacción; verifica que la versión grande no exige más parámetros que la chica).
- [x] `sql/tests/el6-una-sola-version-app-movil.test.sql` pasa en dev y prod; `crear_conduce_simple` y `notificar_modulo` confirmadas como sobrecargas intencionales sin ambigüedad.
- [x] `audit-sin-sobrecargas` (ahora solo marca ambigüedad real, escaneando web + app) pasa en dev y prod con excepciones vacías.
