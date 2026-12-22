-- EM3b: las herramientas del conector/Compa aceptan «RP-00061» (o el uuid) y devuelven `codigo`.
-- p_id pasa de uuid a text (versión nueva + se borra la vieja en el mismo archivo: nunca dos versiones).
-- Los llamadores (herramientas.ts vía PostgREST) mandan el uuid como string: siguen funcionando.
-- Requiere 2026-12-22-em3-reportes-codigo.sql.

create or replace function sgc._reporte_id_de(p text)
returns uuid language sql stable security definer set search_path = sgc, pg_temp as $$
  select case
    when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid
    else sgc.reporte_por_codigo(p)
  end
$$;
revoke all on function sgc._reporte_id_de(text) from public, anon;
grant execute on function sgc._reporte_id_de(text) to authenticated, service_role;

-- ── detalle_reporte_soporte ──────────────────────────────────────────────────
drop function if exists sgc.detalle_reporte_soporte(uuid);
create or replace function sgc.detalle_reporte_soporte(p_id text)
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare
  v_r sgc.reportes_usuario%rowtype;
  v_id uuid;
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then
    raise exception 'No tienes acceso a los reportes de soporte.' using errcode = '42501';
  end if;
  v_id := sgc._reporte_id_de(p_id);
  select * into v_r from sgc.reportes_usuario where id = v_id;
  if not found then
    raise exception 'Reporte no encontrado.' using errcode = 'P0002';
  end if;

  return jsonb_build_object(
    'id', v_r.id, 'codigo', v_r.codigo, 'tipo', v_r.tipo, 'asunto', v_r.asunto, 'descripcion', v_r.descripcion,
    'estado', v_r.estado,
    'autor_id', v_r.usuario_id,
    'autor_nombre', (select nombre from sgc.usuarios where id = v_r.usuario_id),
    'asignado_a', v_r.asignado_a,
    'asignado_nombre', (select nombre from sgc.usuarios where id = v_r.asignado_a),
    'respuesta_admin', v_r.respuesta_admin,
    'created_at', v_r.created_at, 'updated_at', v_r.updated_at, 'resuelto_en', v_r.resuelto_en,
    'fotos_count', (select count(*) from sgc.reportes_usuario_fotos f where f.reporte_id = v_r.id),
    'fotos', coalesce((select jsonb_agg(f.storage_path order by f.created_at) from sgc.reportes_usuario_fotos f where f.reporte_id = v_r.id), '[]'::jsonb),
    'origen', v_r.origen,
    'voz_estado', v_r.voz_estado,
    'voz_resumen', v_r.voz_resumen,
    'voz_transcripcion', v_r.voz_transcripcion,
    'historial_estado', coalesce((
      select jsonb_agg(jsonb_build_object('cuando', a.creado_en, 'quien', au.nombre, 'cambios', a.cambios) order by a.creado_en)
        from sgc.auditoria a left join sgc.usuarios au on au.id = a.actor_id
       where a.tabla = 'reportes_usuario' and a.registro_id = v_r.id::text and a.accion = 'UPDATE'
    ), '[]'::jsonb)
  );
end $$;
revoke all on function sgc.detalle_reporte_soporte(text) from public, anon;
grant execute on function sgc.detalle_reporte_soporte(text) to authenticated, service_role;

-- ── cambiar_estado_reporte ───────────────────────────────────────────────────
drop function if exists sgc.cambiar_estado_reporte(uuid, text, text);
create or replace function sgc.cambiar_estado_reporte(p_id text, p_estado text, p_nota text default null)
returns sgc.reportes_usuario language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_row sgc.reportes_usuario; v_id uuid;
begin
  if not sgc.is_admin() then
    raise exception 'Solo un administrador puede cambiar el estado de un reporte.' using errcode = '42501';
  end if;
  if p_estado not in ('abierto', 'en_progreso', 'resuelto', 'descartado') then
    raise exception 'Ese estado no es válido.' using errcode = '22023';
  end if;
  v_id := sgc._reporte_id_de(p_id);
  update sgc.reportes_usuario
     set estado = p_estado,
         respuesta_admin = coalesce(p_nota, respuesta_admin),
         resuelto_en = case when p_estado in ('resuelto', 'descartado') then now() else resuelto_en end,
         updated_at = now()
   where id = v_id
  returning * into v_row;
  if not found then
    raise exception 'Reporte no encontrado.' using errcode = 'P0002';
  end if;
  return v_row;
end $$;
revoke all on function sgc.cambiar_estado_reporte(text, text, text) from public, anon;
grant execute on function sgc.cambiar_estado_reporte(text, text, text) to authenticated, service_role;

-- ── reporte_ia_resumen ───────────────────────────────────────────────────────
drop function if exists sgc.reporte_ia_resumen(uuid);
create or replace function sgc.reporte_ia_resumen(p_id text)
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare v jsonb;
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then
    raise exception 'Solo Administración o Tecnología pueden ver los resúmenes de reportes.' using errcode = '42501';
  end if;
  select jsonb_build_object(
    'id', r.id, 'codigo', r.codigo, 'asunto', r.asunto, 'tipo', r.tipo, 'estado', r.estado,
    'autor', (select u.nombre from sgc.usuarios u where u.id = r.usuario_id),
    'ia_resumen', r.ia_resumen, 'ia_resumen_at', r.ia_resumen_at)
  into v from sgc.reportes_usuario r where r.id = sgc._reporte_id_de(p_id);
  if v is null then
    raise exception 'Reporte no encontrado.' using errcode = 'P0002';
  end if;
  return v;
end $$;
revoke all on function sgc.reporte_ia_resumen(text) from public, anon;
grant execute on function sgc.reporte_ia_resumen(text) to authenticated, service_role;

-- ── listar_reportes_soporte: + codigo y el texto acepta «RP-61» ──────────────
drop function if exists sgc.listar_reportes_soporte(text, text, date, date, uuid, text, text, integer, timestamptz);
create or replace function sgc.listar_reportes_soporte(
  p_estado text default null, p_tipo text default null, p_desde date default null, p_hasta date default null,
  p_usuario uuid default null, p_modulo text default null, p_texto text default null,
  p_limite integer default 20, p_cursor timestamptz default null)
returns table(id uuid, codigo text, tipo text, asunto text, descripcion text, estado text, autor_id uuid, autor_nombre text,
              autor_roles text, autor_modulos text[], created_at timestamptz, resuelto_en timestamptz,
              respuesta_admin text, fotos_count integer, total_coincidencias bigint)
language plpgsql stable security definer set search_path = sgc, pg_temp as $$
declare
  v_total bigint;
  v_cod uuid := case when p_texto ~* '^\s*(rp)?[-\s]?\d{1,6}\s*$' then sgc.reporte_por_codigo(p_texto) end;
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then
    raise exception 'No tienes acceso a los reportes de soporte.' using errcode = '42501';
  end if;

  select count(*) into v_total
    from sgc.reportes_usuario r
   where (p_estado is null or r.estado = p_estado)
     and (p_tipo is null or r.tipo = p_tipo)
     and (p_desde is null or r.created_at::date >= p_desde)
     and (p_hasta is null or r.created_at::date <= p_hasta)
     and (p_usuario is null or r.usuario_id = p_usuario)
     and (p_texto is null or r.id = v_cod or r.asunto ilike '%' || p_texto || '%' or r.descripcion ilike '%' || p_texto || '%')
     and (p_modulo is null or exists (
           select 1 from sgc.usuarios_roles ur join sgc.roles ro on ro.id = ur.rol_id
            where ur.usuario_id = r.usuario_id and p_modulo = any(ro.modulos)));

  return query
    select
      r.id, r.codigo, r.tipo, r.asunto, r.descripcion, r.estado,
      r.usuario_id, u.nombre::text,
      (select string_agg(distinct ro.nombre, ', ') from sgc.usuarios_roles ur2
         join sgc.roles ro on ro.id = ur2.rol_id where ur2.usuario_id = r.usuario_id)::text,
      (select array_agg(distinct m) from sgc.usuarios_roles ur3
         join sgc.roles ro3 on ro3.id = ur3.rol_id, unnest(ro3.modulos) m where ur3.usuario_id = r.usuario_id),
      r.created_at, r.resuelto_en, r.respuesta_admin,
      (select count(*)::integer from sgc.reportes_usuario_fotos f where f.reporte_id = r.id),
      v_total
    from sgc.reportes_usuario r
    join sgc.usuarios u on u.id = r.usuario_id
   where (p_estado is null or r.estado = p_estado)
     and (p_tipo is null or r.tipo = p_tipo)
     and (p_desde is null or r.created_at::date >= p_desde)
     and (p_hasta is null or r.created_at::date <= p_hasta)
     and (p_usuario is null or r.usuario_id = p_usuario)
     and (p_texto is null or r.id = v_cod or r.asunto ilike '%' || p_texto || '%' or r.descripcion ilike '%' || p_texto || '%')
     and (p_modulo is null or exists (
           select 1 from sgc.usuarios_roles ur join sgc.roles ro on ro.id = ur.rol_id
            where ur.usuario_id = r.usuario_id and p_modulo = any(ro.modulos)))
     and (p_cursor is null or r.created_at < p_cursor)
   order by (case when p_estado is not null then 0 when r.estado in ('abierto','en_progreso') then 0 else 1 end), r.created_at desc
   limit least(coalesce(p_limite, 20), 100);
end $$;
revoke all on function sgc.listar_reportes_soporte(text, text, date, date, uuid, text, text, integer, timestamptz) from public, anon;
grant execute on function sgc.listar_reportes_soporte(text, text, date, date, uuid, text, text, integer, timestamptz) to authenticated, service_role;
