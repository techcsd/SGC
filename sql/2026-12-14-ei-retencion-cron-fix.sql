-- EI (hallazgo de salud 14-dic-2026) — dos crons de retención fallaban TODOS los días en prod:
--   1) sgc-retencion-tablas → sgc.purgar_retencion_tablas(): el DELETE de weather_snapshots viola
--      bitacoras_weather_snapshot_id_fkey (4 bitácoras apuntan a snapshots viejos). Un solo snapshot referenciado abortaba TODA la
--      función: tampoco corrían la retención de app_error_reports, el archivo de auditoría ni la purga de posiciones GPS.
--      Ahora: no se borra un snapshot que una bitácora aún usa, y cada paso va en su propio bloque (si uno falla, los demás corren
--      y el error queda en el resultado y en un WARNING).
--   2) sgc-wa-purgar-mensajes-grupo → sgc.wa_purgar_mensajes_viejos(): hacía DELETE directo en storage.objects, que Supabase prohíbe
--      («Use the Storage API»); por eso NUNCA se purgaban los mensajes de grupo de más de 180 días (ni sus adjuntos; Ley 172-13).
--      Ahora la función borra los mensajes y ENCOLA los archivos en sgc.wa_media_por_borrar; la edge wa-extract (tarea
--      `purgar_media`, cron diario 08:30 UTC) los borra con la Storage API y vacía la cola.
-- Reversa: sql/_reversa/2026-12-14-ei-retencion-cron-fix.reversa.sql

begin;

-- ── 1) Retención de tablas ────────────────────────────────────────────────────
create or replace function sgc.purgar_retencion_tablas()
 returns jsonb
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_res jsonb := '{}'::jsonb;
  v_dias int;
  v_n int;
  r record;
begin
  for r in
    select * from (values
      ('domain_checks',     'checked_at',   'retencion_domain_checks_dias',     'true'),
      ('notif_entregas',    'created_at',   'retencion_notif_entregas_dias',    'true'),
      -- un snapshot de clima que una bitácora todavía usa NO se borra (FK bitacoras_weather_snapshot_id_fkey)
      ('weather_snapshots', 'capturado_en', 'retencion_weather_snapshots_dias',
         'not exists (select 1 from sgc.bitacoras b where b.weather_snapshot_id = weather_snapshots.id)'),
      ('app_error_reports', 'created_at',   'retencion_app_error_reports_dias', 'true')
    ) t(tabla, col, clave, extra)
  loop
    v_dias := coalesce(nullif((select valor from sgc.parametros where clave = r.clave), '')::int, 0);
    if v_dias >= 7 then
      begin
        execute format('delete from sgc.%I where %I < now() - make_interval(days => $1) and (%s)', r.tabla, r.col, r.extra) using v_dias;
        get diagnostics v_n = row_count;
        v_res := v_res || jsonb_build_object(r.tabla, v_n);
      exception when others then
        v_res := v_res || jsonb_build_object(r.tabla || '_error', sqlerrm);
        raise warning 'purgar_retencion_tablas: % falló: %', r.tabla, sqlerrm;
      end;
    end if;
  end loop;

  -- auditoria: se archiva (mueve), nunca se pierde
  begin
    v_dias := coalesce(nullif((select valor from sgc.parametros where clave = 'retencion_auditoria_dias'), '')::int, 0);
    if v_dias >= 30 then
      with mov as (
        delete from sgc.auditoria where creado_en < now() - make_interval(days => v_dias) returning *
      )
      insert into sgc.auditoria_archivo select * from mov;
      get diagnostics v_n = row_count;
      v_res := v_res || jsonb_build_object('auditoria_archivada', v_n);
    end if;
  exception when others then
    v_res := v_res || jsonb_build_object('auditoria_error', sqlerrm);
    raise warning 'purgar_retencion_tablas: auditoría falló: %', sqlerrm;
  end;

  begin
    v_n := sgc.purgar_posiciones_viejas();   -- gps_retencion_dias
    v_res := v_res || jsonb_build_object('chofer_posiciones', v_n);
  exception when others then
    v_res := v_res || jsonb_build_object('posiciones_error', sqlerrm);
    raise warning 'purgar_retencion_tablas: posiciones falló: %', sqlerrm;
  end;
  return v_res;
end $function$;

-- ── 2) Cola de adjuntos de WhatsApp por borrar (la edge los borra con la Storage API) ──
create table if not exists sgc.wa_media_por_borrar (
  path        text primary key,
  encolado_en timestamptz not null default now()
);
comment on table sgc.wa_media_por_borrar is 'EI — adjuntos del bucket wa-media de mensajes ya purgados (>180 días). La edge wa-extract (tarea purgar_media) los borra con la Storage API y vacía esta cola. Solo service_role.';
alter table sgc.wa_media_por_borrar enable row level security;
revoke all on sgc.wa_media_por_borrar from public, anon, authenticated;
grant select, insert, delete on sgc.wa_media_por_borrar to service_role;

create or replace function sgc.wa_purgar_mensajes_viejos()
 returns integer
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
declare v_n int;
begin
  -- Los archivos NO se pueden borrar desde SQL (Supabase lo prohíbe): se encolan y los borra la edge con la Storage API.
  insert into sgc.wa_media_por_borrar (path)
    select distinct media_ref from sgc.wa_mensajes_grupo
     where media_ref is not null and enviado_en < now() - interval '180 days'
    on conflict (path) do nothing;
  delete from sgc.wa_mensajes_grupo where enviado_en < now() - interval '180 days';
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;

-- ── 3) Cron diario que dispara la purga de archivos (después de la purga de mensajes de las 08:20 UTC) ──
do $$ begin perform cron.unschedule('sgc-wa-purgar-media'); exception when others then null; end $$;
select cron.schedule('sgc-wa-purgar-media', '30 8 * * *', $cron$
  select net.http_post(
    url := sgc.edge_url('wa-extract'),
    headers := jsonb_build_object('Content-Type','application/json',
      'x-sync-secret', (select decrypted_secret from vault.decrypted_secrets where name='infra_sync_secret')),
    body := '{"tarea":"purgar_media"}'::jsonb)
$cron$);

commit;
