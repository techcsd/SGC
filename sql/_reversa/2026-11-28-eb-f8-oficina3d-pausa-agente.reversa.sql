-- REVERSA de sql/2026-11-28-eb-f8-oficina3d-pausa-agente.sql (NO ejecutar sin decision humana).
-- No borra tablas ni columnas. Las claves agente_*_pausado de sgc.parametros quedan inertes.
begin;
drop trigger if exists trg_ing_tareas_agente_pausado on sgc.agente_ingeniero_tareas;
drop function if exists sgc.tg_ing_tareas_agente_pausado();
-- ing_config_leer vuelve a su definicion original de EA3 (sin las claves de pausa por agente).
create or replace function sgc.ing_config_leer()
returns jsonb language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select jsonb_build_object(
      'agentes_auto_prod', true, 'agentes_pausa_total', false, 'max_prod_por_dia', 3,
      'max_archivos', 8, 'max_lineas', 300, 'presupuesto_ia_dia_usd', 10,
      'max_intentos', 3, 'max_pr_barrido', 2)
    || coalesce((select jsonb_object_agg(clave, valor) from sgc.agente_ingeniero_config), '{}'::jsonb);
$$;
revoke all on function sgc.ing_config_leer() from public, anon, authenticated;
grant execute on function sgc.ing_config_leer() to service_role;
drop function if exists sgc.agentes_pausas_leer();
drop function if exists sgc.agente_pausar(text, boolean);
drop function if exists sgc.agente_pausado(text);
commit;
