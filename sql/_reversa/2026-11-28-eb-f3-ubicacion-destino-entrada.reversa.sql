-- Reversa de 2026-11-28-eb-f3-ubicacion-destino-entrada.sql (script de rollback: se registra, NO se ejecuta sin OK).
begin;
drop trigger if exists entradas_validar_ubicacion_destino on sgc.entradas_inventario;
drop function if exists sgc.entradas_validar_ubicacion_destino();
-- alter table sgc.entradas_inventario drop column ubicacion_destino_id;  -- solo si: select count(*) from sgc.entradas_inventario where ubicacion_destino_id is not null = 0
commit;
