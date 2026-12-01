-- 2026-12-01 -- PROMPT-162 F12 (ED20): correo con proveedor de respaldo (Resend primario, Brevo secundario).
-- Causa: Resend agoto la cuota mensual (886 fallidas 25-27 nov, resto en espera). Aditiva: funcion nueva,
-- columna nueva nullable, 2 parametros. Sin DROP. La llave de Brevo se carga en Vault (nombre 'brevo_api_key')
-- por Xaviel; sin ella el emisor se comporta como antes.
-- Reversa: sql/_reversa/2026-12-01-ed-correo-respaldo.reversa.sql
begin;
set local lock_timeout = '3s';

create or replace function sgc.get_correo_api_key(p_proveedor text)
returns text
language sql
security definer
set search_path = vault, pg_temp
as $$
  select decrypted_secret from vault.decrypted_secrets
  where name = case p_proveedor when 'resend' then 'resend_api_key' when 'brevo' then 'brevo_api_key' end
  limit 1;
$$;
revoke all on function sgc.get_correo_api_key(text) from public, anon, authenticated;
grant execute on function sgc.get_correo_api_key(text) to service_role;

alter table sgc.notif_entregas add column if not exists proveedor text;
comment on column sgc.notif_entregas.proveedor is 'ED20: proveedor de correo que entrego (resend|brevo). Null = historico/otros canales.';

insert into sgc.parametros (clave, valor, descripcion) values
  ('correo_proveedores_orden', 'resend,brevo', 'ED20: orden de proveedores de correo (se conmuta al siguiente por cuota/5xx/llave).'),
  ('correos_espera_por_corrida', '40', 'ED20: tope de correos en espera que correos-reintentar drena por corrida.')
on conflict (clave) do nothing;

-- Reintento cada 15 min (antes 1 h): el tope de intentos pasa de 48 a 192 para conservar las ~48 h de gracia.
update sgc.parametros set valor = '192' where clave = 'correos_espera_max_intentos' and valor = '48';
select cron.unschedule('sgc-correos-reintentar') where exists (select 1 from cron.job where jobname = 'sgc-correos-reintentar');
select cron.schedule('sgc-correos-reintentar', '*/15 * * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/correos-reintentar',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{}'::jsonb);$cron$);

commit;
