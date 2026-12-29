-- Reversa de EN3.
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
           count(*) filter (where en.estado = 'pendiente') as pendientes,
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
    select ap.usuario_id, e.id as entregable_id, e.frecuencia, e.dias, e.hora_limite, dd.d
      from sgc.agente_personal ap
      join sgc.usuarios u on u.id = ap.usuario_id and u.activo and not coalesce(u.es_prueba, false)
      join sgc.agente_entregables e on e.activo and e.frecuencia <> 'por_evento'
       and (e.usuario_id = ap.usuario_id
            or e.rol_id in (select ur.rol_id from sgc.usuarios_roles ur where ur.usuario_id = ap.usuario_id))
      cross join dias dd
     where ap.activo
  ),
  fila as (
    select usuario_id, entregable_id,
      case frecuencia
        when 'diaria'  then d
        when 'semanal' then (date_trunc('week', d)::date + (dias[1] - 1))
        else (date_trunc('month', d)::date + (dias[1] - 1)) end as vence_dia,
      sgc.agente_periodo_de(frecuencia, d) as periodo, hora_limite, frecuencia, dias, d
      from base
  )
  insert into sgc.agente_entregas (entregable_id, usuario_id, periodo, vence_at)
  select distinct on (entregable_id, usuario_id, periodo)
         entregable_id, usuario_id, periodo,
         ((vence_dia + hora_limite) at time zone 'America/Santo_Domingo')
    from fila
   where ((frecuencia = 'diaria' and extract(isodow from d)::int = any(dias)) or frecuencia in ('semanal','mensual'))
     and ((vence_dia + hora_limite) at time zone 'America/Santo_Domingo') >= now() - interval '1 day'
   order by entregable_id, usuario_id, periodo
  on conflict (entregable_id, usuario_id, periodo) do nothing;
  get diagnostics n = row_count;
  return n;
end $function$;

drop function if exists sgc.agente_equipo_detalle(uuid);

update sgc.agente_entregas
   set estado = substring(evidencia_nota from 'antes: ([a-z]+)'), evidencia_nota = null
 where estado = 'exento' and evidencia_nota like 'EN3 duplicada (antes: %';

notify pgrst, 'reload schema';
commit;
