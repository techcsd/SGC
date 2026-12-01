-- Reversa de 2026-12-01-ed-correo-respaldo.sql (la columna proveedor se conserva: es solo informativa).
drop function if exists sgc.get_correo_api_key(text);
delete from sgc.parametros where clave in ('correo_proveedores_orden','correos_espera_por_corrida');
update sgc.parametros set valor = '48' where clave = 'correos_espera_max_intentos' and valor = '192';
select cron.unschedule('sgc-correos-reintentar') where exists (select 1 from cron.job where jobname = 'sgc-correos-reintentar');
select cron.schedule('sgc-correos-reintentar', '7 * * * *', $cron$select net.http_post(url := '' || sgc.edge_base_url() || '/functions/v1/correos-reintentar', headers := jsonb_build_object('Content-Type','application/json','x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')), body := '{}'::jsonb);$cron$);
