# Release 1.248.1 — EL5: una sola versión de 8 funciones (21-dic-2026)

- Equipo/tester: Claude (dev y prod, con rollback)
- Versión de origen: 1.248.0
- Resultado: OK — solo SQL + guardián; sin cambios de pantalla
- Probado por: Claude · 2026-12-21
- Fecha: 2026-12-21

- [x] Migración `sql/2026-12-21-el5-una-sola-version-8-funciones.sql` aplicada en dev y prod (una sola transacción).
- [x] `sql/tests/el5-una-sola-version-8-funciones.test.sql` pasa en dev y prod: 1 versión por nombre y los parámetros viejos siguen resolviendo (defaults).
- [x] Llamadas con el juego de parámetros viejo y nuevo de inventario_almacen, sugerir_vehiculo_tarjeta y validar_km_vehiculo resuelven en dev y prod (rollback).
- [x] `audit-sin-sobrecargas` pasa en dev y prod (la web sin excepciones; 7 de la app móvil quedan como deuda registrada).
