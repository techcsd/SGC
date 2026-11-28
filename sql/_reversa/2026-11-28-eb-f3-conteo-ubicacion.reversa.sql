-- Reversa de 2026-11-28-eb-f3-conteo-ubicacion.sql (script de rollback: se registra, NO se ejecuta sin OK).
-- Restaura las funciones a su definicion anterior (conteo del almacen completo). La columna se deja (puede haber conteos con ubicacion).
-- Antes de ejecutar: volver a crear conteo_fisico_abrir(uuid, boolean) y los cuerpos originales de guardar/detalle/aplicar
-- (definicion de BL4 «conteo fisico con ciclo de vida»; esta migracion solo agrega las ramas con ubicacion_id).
begin;
drop trigger if exists conteos_validar_ubicacion on sgc.conteos_inventario;
drop function if exists sgc.conteos_validar_ubicacion();
commit;
