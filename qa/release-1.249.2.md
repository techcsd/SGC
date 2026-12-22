# Release 1.249.2 — hotfix Alquiler por foto del horómetro (22-dic-2026)

- Equipo/tester: Claude (solo dev) a pedido de Xaviel
- Versión de origen: 1.249.1
- Resultado: OK (SQL/unitarias); la prueba con foto real la hace la app (csd-app) al salir
- Probado por: Claude · 2026-12-22
- Fecha: 2026-12-22

## Hecho y verificado (dev)
- [x] `hf-alquiler-lecturas-foto` aplicada en dev y registrada en el ledger.
- [x] `sql/tests/hf-alquiler-lecturas-foto.test.sql` PASS: 4 fotos del día (inicio, comida, reanudar, fin) = 8 h; idempotente por client_uuid; rechaza lectura menor a la anterior; combustible sin conduce; el externo ve solo su contrato y sin tarifa; Flota queda en el horómetro nuevo.
- [x] `sql/tests/em10-alquiler-maquinaria.test.sql` (aislamiento del externo) PASS con la tabla nueva.
- [x] Panel «Horas de uso» en la web; claves en/ht.
