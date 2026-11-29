-- Reversa de 2026-11-29-eb-f3-conduce-fijar-ubicacion.sql (NO se ejecuta sola).
begin;
drop function if exists sgc.conduce_fijar_ubicacion_origen(uuid, uuid);
commit;
