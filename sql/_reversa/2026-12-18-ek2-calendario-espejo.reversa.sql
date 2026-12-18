-- Reversa de ek2-calendario-espejo (solo dev/pruebas: BORRA el espejo de calendarios y el estado de conexión).
begin;
select cron.unschedule(jobname) from cron.job where jobname in ('calendario-sync-respaldo','calendario-canales-renovar','calendario-retencion');
delete from sgc.envios_automaticos where familia = 'calendario';
drop function if exists sgc.calendario_mis_eventos(timestamptz, timestamptz);
drop function if exists sgc.calendario_mi_estado();
drop trigger if exists calendario_cuenta_alta on sgc.usuarios;
drop function if exists sgc.tg_calendario_cuenta_alta();
drop table if exists sgc.calendario_eventos;
drop table if exists sgc.calendario_cuentas;
commit;
