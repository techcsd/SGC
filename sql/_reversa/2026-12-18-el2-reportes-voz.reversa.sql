-- Reversa de EL2: quita los crons. NO restaura la versión de 5 parámetros de crear_reporte_app (la de 10 con defaults
-- sirve igual a la app vieja; recrear la de 5 reintroduciría la sobrecarga). Las columnas de voz quedan (inocuas);
-- bórralas solo si se confirma que no hay audios: alter table sgc.reportes_usuario drop column voz_audio_path, ...
select cron.unschedule('reporte-voz-servidor');
select cron.unschedule('reporte-voz-purga');
