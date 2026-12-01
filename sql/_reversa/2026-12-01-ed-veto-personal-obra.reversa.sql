-- Reversa de 2026-12-01-ed-veto-personal-obra.sql
-- 1) trigger y funciones nuevas  2) restaurar cuerpo previo de las 4 funciones (copiado de dev/prod antes de ED)  3) quitar permisos  4) tablas.
drop trigger if exists trg_personal_obra_veto on sgc.personal_obra;
drop function if exists sgc.tg_personal_obra_veto();

-- permisos por rol
update sgc.roles set permisos = permisos - 'proyectos.vetos' where permisos ? 'proyectos.vetos';

-- funciones previas (cuerpo vivo antes de ED)
create or replace function sgc.levantamiento_marcar(p_personal_id uuid, p_presente boolean)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_hoy date := (now() at time zone 'America/Santo_Domingo')::date;
  v_proyecto uuid; v_lev uuid; v_cerrado timestamptz;
begin
  select proyecto_id into v_proyecto from sgc.personal_obra where id = p_personal_id and eliminado_at is null;
  if not found then raise exception 'Persona no encontrada.' using errcode = 'P0002'; end if;
  if not sgc.puede_gestionar_personal_obra(v_proyecto) then
    raise exception 'No puedes gestionar el personal de esta obra.' using errcode = '42501';
  end if;
  insert into sgc.personal_obra_levantamientos (proyecto_id, fecha, registrado_por)
  values (v_proyecto, v_hoy, auth.uid())
  on conflict (proyecto_id, fecha) do update set proyecto_id = excluded.proyecto_id
  returning id, cerrado_at into v_lev, v_cerrado;
  if v_cerrado is not null then
    raise exception 'El levantamiento de hoy ya está cerrado.' using errcode = '22023';
  end if;
  insert into sgc.personal_obra_levantamiento_lineas (levantamiento_id, personal_id, presente, origen, marcado_por)
  values (v_lev, p_personal_id, p_presente, 'marcado', auth.uid())
  on conflict (levantamiento_id, personal_id)
    do update set presente = excluded.presente, marcado_por = auth.uid(), marcado_at = now();
end $function$;

create or replace function sgc.fusionar_personal_obra(p_keep uuid, p_drop uuid, p_motivo text DEFAULT NULL::text)
 RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_uid uuid := auth.uid();
begin
  if not (sgc.is_admin()
          or exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id=ur.rol_id
                     where ur.usuario_id = v_uid and r.codigo in ('legal','abogado'))) then
    raise exception 'Solo admin o Legal pueden fusionar registros de personal' using errcode = '42501';
  end if;
  if p_keep = p_drop then raise exception 'No se puede fusionar un registro consigo mismo'; end if;
  if not exists (select 1 from sgc.personal_obra where id = p_keep and eliminado_at is null) then
    raise exception 'El registro a conservar no existe o ya fue eliminado'; end if;
  if not exists (select 1 from sgc.personal_obra where id = p_drop and eliminado_at is null) then
    raise exception 'El registro a descartar no existe o ya fue eliminado'; end if;
  update sgc.personal_obra_fotos f set personal_id = p_keep
   where f.personal_id = p_drop
     and not exists (select 1 from sgc.personal_obra_fotos k where k.personal_id = p_keep and k.tipo = f.tipo);
  delete from sgc.personal_obra_fotos where personal_id = p_drop;
  update sgc.personal_obra_firmas set personal_id = p_keep where personal_id = p_drop;
  update sgc.personal_obra
     set eliminado_at = now(), eliminado_por = v_uid,
         eliminado_motivo = coalesce(nullif(trim(p_motivo),''), 'Fusionado con ' || p_keep::text)
   where id = p_drop;
end;
$function$;

create or replace function sgc.importar_personal_obra(p_proyecto_id uuid, p_rows jsonb, p_lote uuid, p_modo text DEFAULT 'actualizar'::text)
 RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path TO 'sgc', 'public'
AS $function$
declare
  v_row jsonb; v_i int := 0;
  v_creados int := 0; v_actualizados int := 0; v_saltados int := 0;
  v_errores jsonb := '[]'::jsonb;
  v_doc text; v_nombre text; v_existe uuid;
begin
  if not sgc.puede_gestionar_personal_obra(p_proyecto_id) then
    raise exception 'No autorizado para gestionar el personal de esta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo' using errcode = 'AT400';
  end if;
  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_nombre := nullif(trim(v_row->>'nombre'), '');
    v_doc := nullif(trim(v_row->>'documento_numero'), '');
    begin
      if v_nombre is null then
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'Falta el nombre');
        continue;
      end if;
      v_existe := null;
      if v_doc is not null then
        select id into v_existe from sgc.personal_obra
         where proyecto_id = p_proyecto_id and documento_numero = v_doc limit 1;
      end if;
      if v_existe is not null then
        if p_modo = 'saltar' then
          v_saltados := v_saltados + 1;
          continue;
        end if;
        update sgc.personal_obra set
          nombre = v_nombre,
          apellido = nullif(trim(v_row->>'apellido'), ''),
          nacionalidad = coalesce(nullif(trim(v_row->>'nacionalidad'), ''), nacionalidad),
          tipo_documento = coalesce(nullif(trim(v_row->>'tipo_documento'), ''), tipo_documento),
          cargo_id = coalesce(nullif(v_row->>'cargo_id','')::uuid, cargo_id),
          notas = coalesce(nullif(trim(v_row->>'notas'), ''), notas),
          updated_at = now()
        where id = v_existe;
        v_actualizados := v_actualizados + 1;
      else
        insert into sgc.personal_obra
          (proyecto_id, nombre, apellido, nacionalidad, tipo_documento, documento_numero,
           cargo_id, notas, registrado_por, lote_import)
        values (
          p_proyecto_id, v_nombre, nullif(trim(v_row->>'apellido'), ''),
          coalesce(nullif(trim(v_row->>'nacionalidad'), ''), 'dominicano'),
          coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'),
          v_doc, nullif(v_row->>'cargo_id','')::uuid,
          nullif(trim(v_row->>'notas'), ''), auth.uid(), p_lote);
        v_creados := v_creados + 1;
      end if;
    exception when others then
      v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', SQLERRM);
    end;
  end loop;
  return jsonb_build_object('creados', v_creados, 'actualizados', v_actualizados,
                            'saltados', v_saltados, 'errores', v_errores);
end;
$function$;

-- importar_listado_personal_obra: restaurar con el cuerpo previo (idéntico a sql/2026-10-29-db9 / vigente antes de ED:
-- el mismo cuerpo del archivo ED sin el bloque "ED — veto", sin v_vetados/v_veto/v_motivo y sin 'vetados' en el retorno).
-- Se obtiene con: git show feature/ed-ronda-01122026:<archivo que la definió> o pg_get_functiondef en prod (no tocada por ED).

drop function if exists sgc.rrhh_candidato_veto_alerta(uuid,text,text);
drop function if exists sgc.personal_obra_vetos_listar(text,uuid,text);
drop function if exists sgc.personal_obra_vetados_en_obra(uuid);
drop function if exists sgc.personal_obra_veto_registrar_intento(text,text,uuid,text);
drop function if exists sgc.personal_obra_veto_consultar(text,text,text,text,text);
drop function if exists sgc.personal_obra_veto_levantar(uuid,text);
drop function if exists sgc.personal_obra_vetar(uuid,text,text,text,text,text,text);
drop function if exists sgc._veto_log_intento(uuid,uuid,jsonb);
drop function if exists sgc.veto_vigente_id(text,text,boolean);
drop function if exists sgc._veto_nombre_norm(text,text);
drop function if exists sgc.veto_puede_ver();
drop function if exists sgc.veto_puede_operar();
drop table if exists sgc.personal_obra_veto_eventos;
drop table if exists sgc.personal_obra_vetos;
drop function if exists sgc.tg_veto_eventos_append_only();
