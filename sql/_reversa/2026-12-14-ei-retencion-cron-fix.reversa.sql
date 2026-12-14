-- Reversa de 2026-12-14-ei-retencion-cron-fix.sql: funciones como estaban en PROD el 14-dic-2026 (con los defectos originales).
begin;
do $$ begin perform cron.unschedule('sgc-wa-purgar-media'); exception when others then null; end $$;
CREATE OR REPLACE FUNCTION sgc.purgar_retencion_tablas()
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_res jsonb := '{}'::jsonb;
  v_dias int;
  v_n int;
  r record;
begin
  for r in
    select * from (values
      ('domain_checks',     'checked_at',   'retencion_domain_checks_dias'),
      ('notif_entregas',    'created_at',   'retencion_notif_entregas_dias'),
      ('weather_snapshots', 'capturado_en', 'retencion_weather_snapshots_dias'),
      ('app_error_reports', 'created_at',   'retencion_app_error_reports_dias')
    ) t(tabla, col, clave)
  loop
    v_dias := coalesce(nullif((select valor from sgc.parametros where clave = r.clave), '')::int, 0);
    if v_dias >= 7 then
      execute format('delete from sgc.%I where %I < now() - make_interval(days => $1)', r.tabla, r.col) using v_dias;
      get diagnostics v_n = row_count;
      v_res := v_res || jsonb_build_object(r.tabla, v_n);
    end if;
  end loop;

  -- auditoria: se archiva (mueve), nunca se pierde
  v_dias := coalesce(nullif((select valor from sgc.parametros where clave = 'retencion_auditoria_dias'), '')::int, 0);
  if v_dias >= 30 then
    with mov as (
      delete from sgc.auditoria where creado_en < now() - make_interval(days => v_dias) returning *
    )
    insert into sgc.auditoria_archivo select * from mov;
    get diagnostics v_n = row_count;
    v_res := v_res || jsonb_build_object('auditoria_archivada', v_n);
  end if;

  v_n := sgc.purgar_posiciones_viejas();   -- gps_retencion_dias
  v_res := v_res || jsonb_build_object('chofer_posiciones', v_n);
  return v_res;
end $function$;

CREATE OR REPLACE FUNCTION sgc.wa_purgar_mensajes_viejos()
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_n int;
begin
  delete from storage.objects
    where bucket_id = 'wa-media'
      and name in (select media_ref from sgc.wa_mensajes_grupo
                    where media_ref is not null and enviado_en < now() - interval '180 days');
  delete from sgc.wa_mensajes_grupo where enviado_en < now() - interval '180 days';
  get diagnostics v_n = row_count;
  return v_n;
end;
$function$;


-- la cola solo se borra si está vacía (si tiene rutas pendientes, vaciarla antes con la edge o decidir qué hacer con ellas)
do $r$ begin
  if not exists (select 1 from sgc.wa_media_por_borrar) then drop table if exists sgc.wa_media_por_borrar; end if;
end $r$;
commit;
