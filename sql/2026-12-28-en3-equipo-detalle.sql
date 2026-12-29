-- EN3 (RP-00069) — detalle por persona en «Mi equipo», pendientes hasta hoy y sin entregas duplicadas por tener dos roles.
-- Aditiva. Generada desde las definiciones vivas (dev = prod, 28-dic-2026).
begin;

CREATE OR REPLACE FUNCTION sgc.agente_mi_equipo()
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid(); v_roles text[]; v_todos boolean;
begin
  if v_uid is null then return '[]'::jsonb; end if;
  select coalesce(array_agg(distinct x), '{}') into v_roles
    from sgc.usuarios_roles ur join sgc.agente_plantillas_rol p on p.rol_id = ur.rol_id and p.activo,
         lateral unnest(p.ve_equipo_de) x
   where ur.usuario_id = v_uid;
  v_todos := '*' = any(v_roles);
  if coalesce(array_length(v_roles, 1), 0) = 0 then return '[]'::jsonb; end if;
  return coalesce((select jsonb_agg(t order by t.nombre) from (
    select u.id as usuario_id, u.nombre,
           (select string_agg(distinct r.nombre, ', ') from sgc.usuarios_roles ur2 join sgc.roles r on r.id = ur2.rol_id where ur2.usuario_id = u.id) as roles,
           count(*) filter (where en.estado = 'entregado' and en.periodo >= date_trunc('week', (now() at time zone 'America/Santo_Domingo'))::date) as entregadas_semana,
           count(*) filter (where en.estado = 'pendiente'
             and coalesce((en.vence_at at time zone 'America/Santo_Domingo')::date, en.periodo) <= (now() at time zone 'America/Santo_Domingo')::date) as pendientes,
           count(*) filter (where en.estado = 'atrasado') as atrasadas,
           (select count(*) from sgc.agente_solicitudes s where s.para_usuario = u.id and s.estado = 'abierta' and s.created_at < now() - interval '4 hours') as preguntas_sin_respuesta
      from sgc.agente_personal ap
      join sgc.usuarios u on u.id = ap.usuario_id and u.activo and not coalesce(u.es_prueba, false)
      left join sgc.agente_entregas en on en.usuario_id = u.id and en.periodo >= current_date - 14
     where u.id <> v_uid
       and (v_todos or exists (select 1 from sgc.usuarios_roles ur3 join sgc.roles r3 on r3.id = ur3.rol_id
                                where ur3.usuario_id = u.id and r3.codigo = any(v_roles)))
     group by u.id, u.nombre) t), '[]'::jsonb);
end $function$;

-- Detalle de UNA persona del equipo. Misma puerta que agente_mi_equipo: fuera de tu equipo devuelve null.
-- Nunca devuelve texto libre de la persona (notas de evidencia, recordatorios, conversaciones).
create or replace function sgc.agente_equipo_detalle(p_usuario uuid)
 returns jsonb language plpgsql stable security definer set search_path to 'sgc', 'pg_temp'
as $function$
declare v_uid uuid := auth.uid(); v_roles text[]; v_nombre text; v_vehiculo text; v_hoy date := (now() at time zone 'America/Santo_Domingo')::date;
begin
  if v_uid is null or p_usuario is null or p_usuario = v_uid then return null; end if;
  select coalesce(array_agg(distinct x), '{}') into v_roles
    from sgc.usuarios_roles ur join sgc.agente_plantillas_rol p on p.rol_id = ur.rol_id and p.activo,
         lateral unnest(p.ve_equipo_de) x
   where ur.usuario_id = v_uid;
  if coalesce(array_length(v_roles, 1), 0) = 0 then return null; end if;

  select u.nombre into v_nombre
    from sgc.agente_personal ap
    join sgc.usuarios u on u.id = ap.usuario_id and u.activo and not coalesce(u.es_prueba, false)
   where u.id = p_usuario
     and ('*' = any(v_roles) or exists (select 1 from sgc.usuarios_roles ur3 join sgc.roles r3 on r3.id = ur3.rol_id
                                         where ur3.usuario_id = u.id and r3.codigo = any(v_roles)));
  if v_nombre is null then return null; end if;

  -- Vehículo que la persona tiene en uso; si no, el que tiene asignado.
  select concat_ws(' · ', nullif(trim(concat_ws(' ', veh.marca, veh.modelo)), ''), nullif(veh.placa, '')) into v_vehiculo
    from (select vu.vehiculo_id, 1 as prioridad, vu.inicio_at as desde from sgc.vehiculo_usos vu
           where vu.usuario_id = p_usuario and vu.fin_at is null and not coalesce(vu.es_prueba, false)
          union all
          select va.vehiculo_id, 2, va.created_at from sgc.vehiculo_asignaciones va
           where va.usuario_id = p_usuario and va.activa) x
    join sgc.vehiculos veh on veh.id = x.vehiculo_id
   order by x.prioridad, x.desde desc limit 1;

  return (
    with f as (
      select en.id as entrega_id, e.nombre, e.frecuencia, e.detector, en.periodo, en.vence_at, en.estado,
             coalesce((en.vence_at at time zone 'America/Santo_Domingo')::date, en.periodo) as vence_dia,
             case when e.detector in ('checklist_vehiculo', 'combustible_registro') then v_vehiculo end as vehiculo
        from sgc.agente_entregas en join sgc.agente_entregables e on e.id = en.entregable_id
       where en.usuario_id = p_usuario and en.periodo >= current_date - 14 and en.estado in ('pendiente', 'atrasado')
    )
    select jsonb_build_object(
      'usuario_id', p_usuario,
      'nombre', v_nombre,
      'atrasadas', coalesce((select jsonb_agg(to_jsonb(f) - 'vence_dia' order by f.vence_at) from f where f.estado = 'atrasado'), '[]'::jsonb),
      'hoy', coalesce((select jsonb_agg(to_jsonb(f) - 'vence_dia' order by f.vence_at) from f where f.estado = 'pendiente' and f.vence_dia <= v_hoy), '[]'::jsonb),
      'recordado_hoy', exists (select 1 from sgc.agente_solicitudes s
                                where s.para_usuario = p_usuario and s.contexto ->> 'origen' = 'recordatorio_equipo'
                                  and (s.created_at at time zone 'America/Santo_Domingo')::date = v_hoy)
    ));
end $function$;
revoke all on function sgc.agente_equipo_detalle(uuid) from public, anon;
grant execute on function sgc.agente_equipo_detalle(uuid) to authenticated, service_role;

CREATE OR REPLACE FUNCTION sgc.agente_solicitud_crear(p_para uuid, p_pregunta text, p_contexto jsonb DEFAULT '{}'::jsonb)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_id uuid; v_uid uuid := auth.uid();
begin
  if v_uid is null then raise exception 'Necesitas iniciar sesión.' using errcode = '42501'; end if;
  if p_para is null or p_para = v_uid then raise exception 'Elige a otra persona para preguntarle.' using errcode = '22023'; end if;
  if not exists (select 1 from sgc.usuarios u where u.id = p_para and u.activo and not coalesce(u.es_prueba, false)) then
    raise exception 'Esa persona no está disponible.' using errcode = '22023';
  end if;
  if p_pregunta is null or length(trim(p_pregunta)) = 0 then raise exception 'Escribe tu pregunta.' using errcode = '22023'; end if;
  -- EN3 — «Recordarle» desde Mi equipo: máximo 1 al día por persona (venga de quien venga).
  if p_contexto ->> 'origen' = 'recordatorio_equipo' and exists (
       select 1 from sgc.agente_solicitudes s
        where s.para_usuario = p_para and s.contexto ->> 'origen' = 'recordatorio_equipo'
          and (s.created_at at time zone 'America/Santo_Domingo')::date = (now() at time zone 'America/Santo_Domingo')::date) then
    raise exception 'Ya se le recordó hoy.' using errcode = '22023';
  end if;
  insert into sgc.agente_solicitudes (de_usuario, para_usuario, pregunta, contexto, proximo_intento)
  values (v_uid, p_para, trim(p_pregunta), coalesce(p_contexto, '{}'), now())
  returning id into v_id;
  return v_id;
end $function$;

CREATE OR REPLACE FUNCTION sgc.agente_entregas_generar(p_desde date, p_hasta date)
 RETURNS integer
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare n integer;
begin
  with dias as (select d::date as d from generate_series(p_desde, p_hasta, interval '1 day') d),
  base as (
    select ap.usuario_id, e.id as entregable_id, lower(trim(e.nombre)) as nombre, e.detector, e.frecuencia, e.dias, e.hora_limite, dd.d
      from sgc.agente_personal ap
      join sgc.usuarios u on u.id = ap.usuario_id and u.activo and not coalesce(u.es_prueba, false)
      join sgc.agente_entregables e on e.activo and e.frecuencia <> 'por_evento'
       and (e.usuario_id = ap.usuario_id
            or e.rol_id in (select ur.rol_id from sgc.usuarios_roles ur where ur.usuario_id = ap.usuario_id))
      cross join dias dd
     where ap.activo
  ),
  fila as (
    select usuario_id, entregable_id, nombre, detector,
      case frecuencia
        when 'diaria'  then d
        when 'semanal' then (date_trunc('week', d)::date + (dias[1] - 1))
        else (date_trunc('month', d)::date + (dias[1] - 1)) end as vence_dia,
      sgc.agente_periodo_de(frecuencia, d) as periodo, hora_limite, frecuencia, dias, d
      from base
  )
  insert into sgc.agente_entregas (entregable_id, usuario_id, periodo, vence_at)
  -- EN3 — el mismo entregable lógico (nombre + detector + frecuencia) sale UNA vez aunque venga de dos roles.
  select distinct on (usuario_id, nombre, detector, frecuencia, periodo)
         entregable_id, usuario_id, periodo,
         ((vence_dia + hora_limite) at time zone 'America/Santo_Domingo')
    from fila
   where ((frecuencia = 'diaria' and extract(isodow from d)::int = any(dias)) or frecuencia in ('semanal','mensual'))
     and ((vence_dia + hora_limite) at time zone 'America/Santo_Domingo') >= now() - interval '1 day'
     and not exists (
       select 1 from sgc.agente_entregas x join sgc.agente_entregables y on y.id = x.entregable_id
        where x.usuario_id = fila.usuario_id and x.periodo = fila.periodo and x.estado <> 'exento'
          and x.entregable_id <> fila.entregable_id
          and lower(trim(y.nombre)) = fila.nombre and y.detector = fila.detector and y.frecuencia = fila.frecuencia)
   order by usuario_id, nombre, detector, frecuencia, periodo, entregable_id
  on conflict (entregable_id, usuario_id, periodo) do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

-- Duplicadas ABIERTAS ya generadas → exento. Se conserva la entregada; si no, la de menor entregable_id.
with g as (
  select en.id, en.estado,
         row_number() over (partition by en.usuario_id, lower(trim(e.nombre)), e.detector, e.frecuencia, en.periodo
                            order by (en.estado = 'entregado') desc, en.entregable_id) as n
    from sgc.agente_entregas en join sgc.agente_entregables e on e.id = en.entregable_id
   where en.estado <> 'exento' and e.frecuencia <> 'por_evento'
)
update sgc.agente_entregas en
   set estado = 'exento', evidencia_nota = 'EN3 duplicada (antes: ' || g.estado || ')'
  from g
 where g.id = en.id and g.n > 1 and g.estado in ('pendiente', 'atrasado');

notify pgrst, 'reload schema';
commit;
