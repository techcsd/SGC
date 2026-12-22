select cron.unschedule('alquiler-avisos');
drop function if exists sgc.alquiler_avisos();
delete from sgc.notif_tipo where tipo='alquiler';
drop policy if exists em10d_ocultar_externos on sgc.usuarios;
-- directorio_*: re-aplicar su definición anterior (sin es_externo). La columna se conserva.
