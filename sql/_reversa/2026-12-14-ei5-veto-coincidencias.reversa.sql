-- Reversa de 2026-12-14-ei5-veto-coincidencias.sql: vuelve al bloqueo solo por documento (cuerpos copiados de ED).
drop function if exists sgc.personal_obra_veto_consultar(text,text,text,text,text,text,uuid);
create or replace function sgc.tg_personal_obra_veto() returns trigger
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_norm text; v_veto sgc.personal_obra_vetos%rowtype; v_chequear boolean := false;
begin
  if new.eliminado_at is not null then return new; end if;   -- registros en papelera no cuentan
  if tg_op = 'INSERT' then
    v_chequear := true;
  else
    -- cambia el documento, o se reactiva (estado -> activo / activo_en_obra -> true / sale de la papelera)
    v_chequear := sgc.doc_normalizado(new.tipo_documento, new.documento_numero)
                    is distinct from sgc.doc_normalizado(old.tipo_documento, old.documento_numero)
               or (new.estado = 'activo' and old.estado is distinct from 'activo')
               or (new.activo_en_obra and not old.activo_en_obra)
               or old.eliminado_at is not null;
  end if;
  if not v_chequear then return new; end if;
  v_norm := sgc.doc_normalizado(new.tipo_documento, new.documento_numero);
  if v_norm is null then return new; end if;
  select * into v_veto from sgc.personal_obra_vetos v
   where v.estado = 'vigente' and v.doc_normalizado = v_norm
     and v.es_prueba = coalesce(new.es_prueba,false) limit 1;
  if found then
    -- el evento NO se escribe aquí (se revertiría con la excepción): ver cabecera del archivo.
    raise exception 'persona_vetada' using errcode = 'P0001', detail = v_veto.motivo, hint = v_veto.id::text;
  end if;
  return new;
end $$;

create or replace function sgc.personal_obra_veto_consultar(
  p_tipo text default 'cedula', p_numero text default null, p_nombre text default null, p_apellido text default null,
  p_contexto text default 'consulta') returns jsonb
language plpgsql security definer set search_path = sgc, public, pg_temp as $$
declare v_norm text := sgc.doc_normalizado(p_tipo, p_numero); v sgc.personal_obra_vetos%rowtype; v_nn text := sgc._veto_nombre_norm(p_nombre, p_apellido);
        v_pos jsonb := '[]'::jsonb; v_quien text;
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  if v_norm is not null then
    select * into v from sgc.personal_obra_vetos where doc_normalizado = v_norm and estado = 'vigente' order by es_prueba limit 1;
    if found then
      insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle) values (v.id, 'motivo_leido', auth.uid(), jsonb_build_object('contexto', p_contexto));
      select u.nombre into v_quien from sgc.usuarios u where u.id = v.vetado_por;
      return jsonb_build_object('vetado', true, 'posible_coincidencia', '[]'::jsonb, 'veto', jsonb_build_object(
        'id', v.id, 'nombre', btrim(v.nombre || ' ' || coalesce(v.apellido,'')), 'categoria', v.categoria, 'motivo', v.motivo,
        'vetado_por', v.vetado_por, 'vetado_por_nombre', v_quien, 'vetado_at', v.vetado_at));
    end if;
  end if;
  if v_nn is not null then
    select coalesce(jsonb_agg(jsonb_build_object('veto_id', x.id, 'nombre', btrim(x.nombre || ' ' || coalesce(x.apellido,'')), 'categoria', x.categoria, 'tiene_documento', x.doc_normalizado is not null)), '[]'::jsonb)
      into v_pos from sgc.personal_obra_vetos x
     where x.estado = 'vigente' and sgc._veto_nombre_norm(x.nombre, x.apellido) = v_nn
       and (v_norm is null or x.doc_normalizado is distinct from v_norm);
  end if;
  return jsonb_build_object('vetado', false, 'veto', null, 'posible_coincidencia', v_pos);
end $$;


create or replace function sgc.personal_obra_veto_consultar_lote(p_rows jsonb, p_proyecto_id uuid default null) returns jsonb
language plpgsql security definer set search_path = sgc, pg_temp as $$
declare v_prueba boolean := false; v_res jsonb;
begin
  if not sgc.veto_puede_ver() then raise exception 'Sin acceso.' using errcode = '42501'; end if;
  if jsonb_typeof(p_rows) <> 'array' then raise exception 'p_rows debe ser un arreglo' using errcode = '22023'; end if;
  if p_proyecto_id is not null then select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = p_proyecto_id; end if;
  with filas as (
    select distinct on (sgc.doc_normalizado(coalesce(x->>'tipo_documento','cedula'), x->>'documento_numero'))
           x->>'documento_numero' as documento, sgc.doc_normalizado(coalesce(x->>'tipo_documento','cedula'), x->>'documento_numero') as norm
      from jsonb_array_elements(p_rows) x
     where sgc.doc_normalizado(coalesce(x->>'tipo_documento','cedula'), x->>'documento_numero') is not null
  ), hits as (
    select f.documento, v.id, btrim(v.nombre || ' ' || coalesce(v.apellido,'')) nombre, v.categoria, v.motivo
      from filas f join sgc.personal_obra_vetos v on v.doc_normalizado = f.norm and v.estado = 'vigente' and v.es_prueba = coalesce(v_prueba,false)
  ), ev as (
    insert into sgc.personal_obra_veto_eventos (veto_id, tipo, actor, detalle, proyecto_id)
    select h.id, 'motivo_leido', auth.uid(), jsonb_build_object('contexto','import_preview'), p_proyecto_id from hits h returning 1
  )
  select coalesce(jsonb_agg(jsonb_build_object('documento', h.documento, 'veto_id', h.id, 'nombre', h.nombre, 'categoria', h.categoria, 'motivo', h.motivo)), '[]'::jsonb)
    into v_res from hits h;
  return v_res;
end $$;

drop function if exists sgc.personal_obra_veto_excepcion_crear(uuid,text,text,text,text,text,uuid);
drop function if exists sgc.veto_coincidencias(text,text,text,text,text,boolean,uuid);
drop table if exists sgc.personal_obra_veto_excepciones;
drop trigger if exists trg_veto_tel_norm on sgc.personal_obra_vetos;
drop function if exists sgc.tg_veto_tel_norm();
alter table sgc.personal_obra_vetos drop column if exists tel_normalizado;
drop function if exists sgc._veto_nombre_key(text,text);
drop function if exists sgc._veto_tel_norm(text);
drop function if exists sgc._veto_doc_digitos(text);
