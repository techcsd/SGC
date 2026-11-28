-- 2026-11-28 -- PROMPT-158 F5 (EB-10): correos que fallan por cuota de Resend quedan «en espera» (no «fallida») y se reintentan solos.
-- Causa: 886 entregas 'fallida' con motivo resend:cuota_mensual (no es un bug: se agoto la cuota). Ahora el payload se guarda
-- en sgc.correos_en_espera, una edge (correos-reintentar) lo reintenta cada hora y se avisa UNA vez a Tecnologia.
-- Aditiva: se amplia un CHECK (agrega 'en_espera'), tabla y funcion nuevas, cron nuevo. Sin DROP de tablas/columnas.
-- Reversa: sql/_reversa/2026-11-28-eb-correos-en-espera.reversa.sql
begin;
set local lock_timeout = '3s';

alter table sgc.notif_entregas drop constraint if exists notif_entregas_estado_check;
alter table sgc.notif_entregas add constraint notif_entregas_estado_check
  check (estado in ('enviada','entregada','fallida','omitida','en_espera'));

create table if not exists sgc.correos_en_espera (
  id uuid primary key default gen_random_uuid(),
  tipo text not null,
  destinos text[] not null,
  asunto text not null,
  html text not null,
  sin_adjuntos boolean not null default false,
  motivo text not null default 'resend:cuota',
  estado text not null default 'en_espera' check (estado in ('en_espera','enviado','descartado')),
  intentos integer not null default 0,
  ultimo_intento timestamptz,
  enviado_en timestamptz,
  es_prueba boolean not null default false,
  created_at timestamptz not null default now()
);
comment on table sgc.correos_en_espera is 'EB-10: correos pendientes por cuota de Resend. Solo service_role (edge). Se reintentan por correos-reintentar.';
create index if not exists correos_en_espera_estado_idx on sgc.correos_en_espera (estado, created_at);
alter table sgc.correos_en_espera enable row level security;
revoke all on sgc.correos_en_espera from public, anon, authenticated;
grant select, insert, update on sgc.correos_en_espera to service_role;

insert into sgc.parametros (clave, valor, descripcion) values
  ('correos_espera_alerta_horas', '24', 'EB-10: horas minimas entre avisos a Tecnologia de correos en espera por cuota.'),
  ('correos_espera_max_intentos', '48', 'EB-10: intentos antes de descartar un correo en espera (1 por hora).')
on conflict (clave) do nothing;

-- Aviso unico a Tecnologia (in-app; el correo no sirve justo cuando no hay cuota).
create or replace function sgc.correos_en_espera_alertar()
returns jsonb language plpgsql security definer set search_path = sgc, pg_temp as $fn$
declare v_n int; v_horas int;
begin
  select count(*) into v_n from sgc.correos_en_espera where estado = 'en_espera';
  select coalesce(nullif(valor,'')::int, 24) into v_horas from sgc.parametros where clave = 'correos_espera_alerta_horas';
  v_horas := coalesce(v_horas, 24);
  if v_n > 0 and not exists (select 1 from sgc.notificaciones where tipo = 'alerta' and titulo = 'Correos en espera por cuota de Resend'
                              and created_at > now() - make_interval(hours => v_horas)) then
    perform sgc.odoo_notificar_tecnologia('Correos en espera por cuota de Resend',
      v_n || ' correo(s) saldran solos cuando se restablezca la cuota de Resend (se reintentan cada hora). No hay que reenviarlos a mano.', '/tecnologia');
    return jsonb_build_object('avisado', true, 'en_espera', v_n);
  end if;
  return jsonb_build_object('avisado', false, 'en_espera', v_n);
end $fn$;
revoke all on function sgc.correos_en_espera_alertar() from public, anon, authenticated;
grant execute on function sgc.correos_en_espera_alertar() to service_role;

select cron.unschedule('sgc-correos-espera-alertar') where exists (select 1 from cron.job where jobname = 'sgc-correos-espera-alertar');
select cron.schedule('sgc-correos-espera-alertar', '*/30 * * * *', $cron$ select sgc.correos_en_espera_alertar() $cron$);

select cron.unschedule('sgc-correos-reintentar') where exists (select 1 from cron.job where jobname = 'sgc-correos-reintentar');
select cron.schedule('sgc-correos-reintentar', '7 * * * *', $cron$select net.http_post(
    url := '' || sgc.edge_base_url() || '/functions/v1/correos-reintentar',
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{}'::jsonb);$cron$);

commit;
