-- Reversa: vuelve al cuerpo anterior (sin campos nuevos; importacion_caida otra vez siempre calculada).
create or replace function sgc.flota_salud_combustible()
returns jsonb language sql stable security definer set search_path to 'sgc', 'pg_temp'
as $function$
  select case when sgc.is_admin() or sgc.tiene_modulo('flota') then
    jsonb_build_object(
      'registros_total', count(*),
      'km_pendiente_pct', case when count(*) = 0 then 0 else round(100.0 * count(*) filter (where r.km_pendiente) / count(*), 1) end,
      'importadas_total', count(*) filter (where r.importada),
      'ultima_importada', max(r.fecha) filter (where r.importada),
      'dias_sin_importar', (current_date - max(r.fecha) filter (where r.importada)),
      'importacion_caida', coalesce(
        (current_date - max(r.fecha) filter (where r.importada)) >
          coalesce(nullif((select valor from sgc.parametros where clave = 'combustible_importacion_dias_alerta'), '')::int, 21), true),
      'registros_ultimos_30d', count(*) filter (where r.fecha >= current_date - 30))
  else '{}'::jsonb end
    from sgc.registros_combustible r where not coalesce(r.es_prueba, false);
$function$;
delete from sgc.parametros where clave in ('combustible_registro_dias_alerta','combustible_importacion_esperada');
