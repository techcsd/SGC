-- Reversa de 2026-11-28-eb-correos-en-espera.sql (script de rollback: se registra, NO se ejecuta sin OK).
-- No se borra la tabla (puede tener correos pendientes): solo se apagan los crons y se deja la tabla para auditoria.
begin;
select cron.unschedule('sgc-correos-reintentar') where exists (select 1 from cron.job where jobname = 'sgc-correos-reintentar');
select cron.unschedule('sgc-correos-espera-alertar') where exists (select 1 from cron.job where jobname = 'sgc-correos-espera-alertar');
drop function if exists sgc.correos_en_espera_alertar();
delete from sgc.parametros where clave in ('correos_espera_alerta_horas', 'correos_espera_max_intentos');
update sgc.notif_entregas set estado = 'fallida' where estado = 'en_espera';
alter table sgc.notif_entregas drop constraint if exists notif_entregas_estado_check;
alter table sgc.notif_entregas add constraint notif_entregas_estado_check
  check (estado in ('enviada','entregada','fallida','omitida'));
commit;
