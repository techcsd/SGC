drop function if exists sgc.alquiler_lecturas_de(uuid, integer);
drop function if exists sgc.alquiler_horas_resumen(uuid, integer);
drop function if exists sgc.alquiler_combustible_registrar(uuid, date, numeric, text, text, text, text, numeric, uuid, numeric, numeric);
drop function if exists sgc.alquiler_lectura_registrar(uuid, uuid, text, numeric, text, numeric, numeric, timestamptz);
-- Restaurar la firma anterior de combustible: ver sql/2026-12-22-em10-alquiler-maquinaria.sql (alquiler_combustible_registrar).
-- La tabla sgc.alquiler_lecturas y las columnas nuevas de alquiler_combustible se conservan (datos).
