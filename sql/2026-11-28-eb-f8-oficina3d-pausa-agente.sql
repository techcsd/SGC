-- ============================================================================
-- EB-F8 «Oficina de Agentes 3D» — pausa POR AGENTE (28-nov-2026). Aditivo.
--
-- Clave `agente_<clave>_pausado` en sgc.parametros ('true' | 'false', texto).
-- El interruptor global `agentes_pausa_total` (sgc.agente_ingeniero_config) SIGUE
-- mandando: esta migracion no lo toca. Un agente esta frenado si cualquiera de los
-- dos esta activo.
--
--   1) sgc.agente_pausado(clave)            -> lectura (engine + UI)
--   2) sgc.agente_pausar(clave, pausado)    -> RPC solo admin, deja rastro en
--                                              sgc.auditoria y en agente_eventos
--   3) sgc.agentes_pausas_leer()            -> {clave: bool} para la oficina (admin)
--   4) sgc.ing_config_leer()                -> + agente_ingeniero_pausado / agente_guardian_pausado
--                                              (el runner de GitHub y las edges ya la leen)
--   5) trigger de respaldo en agente_ingeniero_tareas: con el Ingeniero pausado no
--      se puede avanzar una tarea a estados activos (misma regla que pausa_total).
--
-- Reversa SIN ejecutar: sql/_reversa/2026-11-28-eb-f8-oficina3d-pausa-agente.reversa.sql
-- ============================================================================
begin;

-- 1) Lectura ------------------------------------------------------------------
create or replace function sgc.agente_pausado(p_clave text)
returns boolean language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select coalesce(
    (select lower(btrim(valor)) = 'true' from sgc.parametros where clave = 'agente_' || p_clave || '_pausado'),
    false);
$$;
revoke all on function sgc.agente_pausado(text) from public, anon;
grant execute on function sgc.agente_pausado(text) to authenticated, service_role;

-- 2) Pausar / reanudar (solo admin) --------------------------------------------
create or replace function sgc.agente_pausar(p_clave text, p_pausado boolean)
returns jsonb language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
declare
  v_agente   uuid;
  v_clave    text := 'agente_' || p_clave || '_pausado';
  v_antes    boolean;
begin
  if not (select sgc.is_admin()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  if p_pausado is null then
    raise exception 'valor_invalido' using errcode = '22023';
  end if;
  select id into v_agente from sgc.agentes where clave = p_clave;
  if v_agente is null then
    raise exception 'agente_desconocido' using errcode = '22023';
  end if;

  v_antes := sgc.agente_pausado(p_clave);

  insert into sgc.parametros (clave, valor, descripcion, updated_at)
  values (v_clave, case when p_pausado then 'true' else 'false' end,
          'EB-F8: pausa por agente desde la Oficina 3D (el global agentes_pausa_total sigue mandando).', now())
  on conflict (clave) do update set valor = excluded.valor, updated_at = now();

  -- Auditoria central (quien, cuando, de que a que).
  insert into sgc.auditoria(tabla, registro_id, accion, actor_id, cambios, datos_antes, datos_despues)
  values ('parametros', v_clave, 'UPDATE', auth.uid(),
          jsonb_build_object('accion', case when p_pausado then 'pausar_agente' else 'reanudar_agente' end, 'agente', p_clave),
          jsonb_build_object('pausado', v_antes),
          jsonb_build_object('pausado', p_pausado));

  -- Rastro visible en la propia oficina (evento del agente).
  insert into sgc.agente_eventos (agente_id, tipo, estado, resumen, evidencia_json)
  values (v_agente, case when p_pausado then 'pausa_agente' else 'reanuda_agente' end,
          case when p_pausado then 'inactivo' else 'observando' end,
          case when p_pausado then 'Pausado por el administrador' else 'Reanudado por el administrador' end,
          jsonb_build_object('por', auth.uid(), 'clave', v_clave));

  return jsonb_build_object('agente', p_clave, 'pausado', p_pausado);
end;
$$;
revoke all on function sgc.agente_pausar(text, boolean) from public, anon;
grant execute on function sgc.agente_pausar(text, boolean) to authenticated;

-- 3) Lectura masiva para la oficina (admin) -------------------------------------
create or replace function sgc.agentes_pausas_leer()
returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if not (select sgc.is_admin()) then
    raise exception 'sin_permiso' using errcode = '42501';
  end if;
  return coalesce(
    (select jsonb_object_agg(a.clave, sgc.agente_pausado(a.clave)) from sgc.agentes a),
    '{}'::jsonb);
end;
$$;
revoke all on function sgc.agentes_pausas_leer() from public, anon;
grant execute on function sgc.agentes_pausas_leer() to authenticated;

-- 4) El runner lee la pausa por agente junto con el resto de la config ----------
create or replace function sgc.ing_config_leer()
returns jsonb language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select jsonb_build_object(
      'agentes_auto_prod', true, 'agentes_pausa_total', false, 'max_prod_por_dia', 3,
      'max_archivos', 8, 'max_lineas', 300, 'presupuesto_ia_dia_usd', 10,
      'max_intentos', 3, 'max_pr_barrido', 2)
    || coalesce((select jsonb_object_agg(clave, valor) from sgc.agente_ingeniero_config), '{}'::jsonb)
    || jsonb_build_object(
      'agente_ingeniero_pausado', sgc.agente_pausado('ingeniero'),
      'agente_guardian_pausado',  sgc.agente_pausado('guardian'));
$$;
revoke all on function sgc.ing_config_leer() from public, anon, authenticated;
grant execute on function sgc.ing_config_leer() to service_role;

-- 5) Respaldo en la base: con el Ingeniero pausado la tarea no avanza -------------
create or replace function sgc.tg_ing_tareas_agente_pausado()
returns trigger language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if new.estado is distinct from old.estado
     and new.estado in ('analizando','en_codigo','en_revision','en_dev','en_prod')
     and sgc.agente_pausado('ingeniero') then
    raise exception 'agente_pausado' using errcode = '55000';
  end if;
  return new;
end;
$$;
drop trigger if exists trg_ing_tareas_agente_pausado on sgc.agente_ingeniero_tareas;
create trigger trg_ing_tareas_agente_pausado
  before update of estado on sgc.agente_ingeniero_tareas
  for each row execute function sgc.tg_ing_tareas_agente_pausado();

commit;
