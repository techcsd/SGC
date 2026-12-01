-- 2026-12-01 -- PROMPT-162 F4 (ED10): la alerta «importacion de la estacion parece caida» era una FALSA ALARMA.
-- Mide la bandera `importada` (importacion masiva de la estacion, ultima 14-sep) pero las echadas se capturan a mano
-- (ultima registrada 30-nov). Nueva version de sgc.flota_salud_combustible() que CONSERVA todos los campos actuales
-- y agrega: ultima_registrada, dias_sin_registrar, registro_caido (> combustible_registro_dias_alerta, default 5).
-- `importacion_caida` solo se calcula si parametros.combustible_importacion_esperada = 'true' (default false).
-- Cuerpo base copiado de la definicion VIVA (dev y prod identicas, 01-dic-2026) — regla 19.
-- Reversa: sql/_reversa/2026-12-01-ed-combustible-salud.reversa.sql
begin;
set local lock_timeout = '3s';

insert into sgc.parametros (clave, valor, descripcion) values
  ('combustible_registro_dias_alerta', '5', 'ED10: dias sin NINGUNA echada registrada (cualquier origen) para marcar el registro como caido.'),
  ('combustible_importacion_esperada', 'false', 'ED10: true solo si se espera una importacion periodica de la estacion; si es false no se alerta por importacion.')
on conflict (clave) do nothing;

create or replace function sgc.flota_salud_combustible()
returns jsonb
language sql
stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
  select case when sgc.is_admin() or sgc.tiene_modulo('flota') then
    jsonb_build_object(
      'registros_total', count(*),
      'km_pendiente_pct', case when count(*) = 0 then 0 else round(100.0 * count(*) filter (where r.km_pendiente) / count(*), 1) end,
      'importadas_total', count(*) filter (where r.importada),
      'ultima_importada', max(r.fecha) filter (where r.importada),
      'dias_sin_importar', (current_date - max(r.fecha) filter (where r.importada)),
      'importacion_esperada', coalesce((select valor from sgc.parametros where clave = 'combustible_importacion_esperada'), 'false') = 'true',
      'importacion_caida',
        case when coalesce((select valor from sgc.parametros where clave = 'combustible_importacion_esperada'), 'false') = 'true'
          then coalesce(
            (current_date - max(r.fecha) filter (where r.importada)) >
              coalesce(nullif((select valor from sgc.parametros where clave = 'combustible_importacion_dias_alerta'), '')::int, 21), true)
          else false end,
      'registros_ultimos_30d', count(*) filter (where r.fecha >= current_date - 30),
      'ultima_registrada', max(r.fecha),
      'dias_sin_registrar', (current_date - max(r.fecha)),
      'registro_caido', coalesce(
        (current_date - max(r.fecha)) >
          coalesce(nullif((select valor from sgc.parametros where clave = 'combustible_registro_dias_alerta'), '')::int, 5), true))
  else '{}'::jsonb end
    from sgc.registros_combustible r
   where not coalesce(r.es_prueba, false);
$function$;

commit;
