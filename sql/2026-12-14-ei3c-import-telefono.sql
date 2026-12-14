-- EI3c — importar personal: columna opcional TELEFONO (se guarda y entra al cruce con vetados por teléfono).
-- Reversa: sql/_reversa/2026-12-14-ei3c-import-telefono.reversa.sql (la función anterior, sin teléfono).
begin;
CREATE OR REPLACE FUNCTION sgc.importar_personal_obra(p_proyecto_id uuid, p_rows jsonb, p_lote uuid, p_modo text DEFAULT 'actualizar'::text)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'public'
AS $function$
declare
  v_row jsonb; v_i int := 0;
  v_creados int := 0; v_actualizados int := 0; v_saltados int := 0; v_vetados int := 0;
  v_errores jsonb := '[]'::jsonb;
  v_doc text; v_nombre text; v_existe uuid; v_veto uuid; v_prueba boolean; v_motivo text;
begin
  if not sgc.puede_gestionar_personal_obra(p_proyecto_id) then
    raise exception 'No autorizado para gestionar el personal de esta obra' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) <> 'array' then
    raise exception 'p_rows debe ser un arreglo' using errcode = 'AT400';
  end if;
  select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = p_proyecto_id;

  for v_row in select * from jsonb_array_elements(p_rows) loop
    v_i := v_i + 1;
    v_nombre := nullif(trim(v_row->>'nombre'), '');
    v_doc := nullif(trim(v_row->>'documento_numero'), '');
    begin
      if v_nombre is null then
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'Falta el nombre');
        continue;
      end if;

      -- ED — veto: una fila vetada NO tumba el lote; se informa con el código estable.
      v_veto := sgc.veto_vigente_id(coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'), v_doc, v_prueba);
      if v_veto is not null then
        select motivo into v_motivo from sgc.personal_obra_vetos where id = v_veto;
        perform sgc._veto_log_intento(v_veto, p_proyecto_id, jsonb_build_object('origen', 'importar_personal_obra', 'fila', v_i));
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'persona_vetada',
                       'codigo', 'persona_vetada', 'veto_id', v_veto, 'motivo', v_motivo);
        v_vetados := v_vetados + 1;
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
          telefono = coalesce(nullif(left(trim(v_row->>'telefono'), 40), ''), telefono),
          updated_at = now()
        where id = v_existe;
        v_actualizados := v_actualizados + 1;
      else
        insert into sgc.personal_obra
          (proyecto_id, nombre, apellido, nacionalidad, tipo_documento, documento_numero,
           cargo_id, notas, telefono, registrado_por, lote_import)
        values (
          p_proyecto_id, v_nombre, nullif(trim(v_row->>'apellido'), ''),
          coalesce(nullif(trim(v_row->>'nacionalidad'), ''), 'dominicano'),
          coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'),
          v_doc, nullif(v_row->>'cargo_id','')::uuid,
          nullif(trim(v_row->>'notas'), ''), nullif(left(trim(v_row->>'telefono'), 40), ''), auth.uid(), p_lote);
        v_creados := v_creados + 1;
      end if;
    exception when others then
      -- red de seguridad: si el trigger lanzó persona_vetada (p. ej. documento con otro formato), el evento se escribe aquí.
      if SQLERRM = 'persona_vetada' then
        perform sgc._veto_log_intento(sgc.veto_vigente_id(coalesce(nullif(trim(v_row->>'tipo_documento'), ''), 'cedula'), v_doc, v_prueba), p_proyecto_id, jsonb_build_object('origen', 'importar_personal_obra', 'fila', v_i));
        v_vetados := v_vetados + 1;
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', 'persona_vetada', 'codigo', 'persona_vetada');
      else
        v_errores := v_errores || jsonb_build_object('fila', v_i, 'documento', v_doc, 'msg', SQLERRM);
      end if;
    end;
  end loop;

  return jsonb_build_object('creados', v_creados, 'actualizados', v_actualizados,
                            'saltados', v_saltados, 'vetados', v_vetados, 'errores', v_errores);
end;
$function$;
commit;
