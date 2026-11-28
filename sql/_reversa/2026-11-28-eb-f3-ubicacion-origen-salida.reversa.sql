-- Reversa de 2026-11-28-eb-f3-ubicacion-origen-salida.sql (script de rollback: se registra, NO se ejecuta sin OK).
-- No se borra la columna si ya hay conduces con ubicacion elegida: primero se revisa con SELECT.
begin;
drop trigger if exists salidas_validar_ubicacion_origen on sgc.salidas_inventario;
drop function if exists sgc.salidas_validar_ubicacion_origen();
-- alter table sgc.salidas_inventario drop column ubicacion_origen_id;  -- solo si: select count(*) from sgc.salidas_inventario where ubicacion_origen_id is not null = 0
commit;
