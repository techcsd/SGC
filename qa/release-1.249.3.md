# Release 1.249.3 — Alquiler en la web con paridad con la app (23-dic-2026)

- Equipo/tester: Claude (solo dev) a pedido de Xaviel
- Versión de origen: 1.249.2
- Resultado: build + guardianes OK; falta la prueba visual con foto real
- Probado por: Claude · 2026-12-23
- Fecha: 2026-12-23

## Hecho y verificado (dev)
- [x] Icono SVG propio (excavadora) para «Alquiler de maquinaria» en el menú (AW12).
- [x] En cada contrato activo: botones «Foto del horómetro», «Registrar combustible» y «Reporte del día» (mismas RPC y bucket `alquiler` que la app).
- [x] La IA lee el horómetro (edge `alquiler-leer-horometro`); la persona confirma o corrige.
- [x] `sql/2026-12-23-hf4-alquiler-reporte-guardar-grant.sql` (grant estático, idempotente) aplicada en dev y registrada.
- [x] Claves en/ht; `npm run build` y guardianes OK.

## Por probar (humano)
- [ ] Web (dev o prod): abrir un contrato activo → «Foto del horómetro» con una foto real → el número propuesto → guardar → aparece en «Fotos del horómetro» y las horas del día.
- [ ] «Registrar combustible» solo con galones, y con foto del horómetro + conduce.
- [ ] «Reporte del día» a mano.
