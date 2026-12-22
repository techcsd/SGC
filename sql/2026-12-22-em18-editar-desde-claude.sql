-- EM18 (N27): editar cosas del SGC desde Claude/Compa. Regla: Claude puede editar lo MISMO que la persona puede editar en esa pantalla.
-- editar_registro / crear_registro son SECURITY INVOKER: la RLS de cada tabla decide (igual que la pantalla), nunca service role.
-- Solo columnas de una lista cerrada. Nunca: borrar, permisos/roles, stock, pagos/sueldos, firmas.
-- p_aplicar=false devuelve «antes → después» SIN escribir (es lo que muestra el borrador antes de confirmar).

create or replace function sgc._edicion_columnas(p_tabla text)
returns text[] language sql immutable as $$
  select case p_tabla
    when 'vehiculos' then array['placa','marca','modelo','anio','color','notas','kilometraje','alias','vin','numero_matricula','numero_seguro','aseguradora','vencimiento_matricula','vencimiento_seguro','vencimiento_marbete','marbete_numero']
    when 'proyectos' then array['nombre','cliente','descripcion','ubicacion','fecha_inicio','fecha_fin_estimada','presupuesto','contacto_nombre','contacto_telefono','porcentaje_pagado','ingeniero_obra','maestro_encargado']
    when 'personal_obra' then array['telefono','notas','cargo_id','cuadrilla','domicilio','permiso_vencimiento','fecha_nacimiento']
    when 'mantenimientos' then array['tipo','descripcion','fecha','costo','kilometraje_al_mantenimiento','proveedor','estado','notas']
    when 'reuniones' then array['titulo','inicio','fin','modalidad','lugar','enlace']
    when 'solicitudes_material' then array['notas','urgencia','fecha_necesidad']
    when 'solicitud_material_items' then array['cantidad','unidad','descripcion']
    else null end
$$;

create or replace function sgc._creacion_columnas(p_tabla text)
returns text[] language sql immutable as $$
  select case p_tabla
    when 'vehiculos' then array['placa','marca','modelo','anio','tipo','color','notas','uso','medida_uso','alias','vin']
    when 'proyectos' then array['nombre','cliente','tipo','descripcion','ubicacion','fecha_inicio','fecha_fin_estimada','presupuesto','contacto_nombre','contacto_telefono']
    else null end
$$;

create or replace function sgc.editar_registro(p_tabla text, p_id uuid, p_cambios jsonb, p_aplicar boolean default true)
returns jsonb language plpgsql security invoker set search_path = sgc, pg_temp as $$
declare
  v_ok text[] := sgc._edicion_columnas(p_tabla); k text; v_antes jsonb; v_fila jsonb; v_set text := ''; v_n int;
begin
  if v_ok is null then raise exception 'Esa tabla no se puede editar desde Claude.' using errcode = '22023'; end if;
  if p_id is null or p_cambios is null or jsonb_typeof(p_cambios) <> 'object' or p_cambios = '{}'::jsonb then
    raise exception 'Indica qué campos cambiar.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if k <> all (v_ok) then raise exception 'El campo % no se puede editar desde Claude (permitidos: %).', k, array_to_string(v_ok, ', ') using errcode = '22023'; end if;
  end loop;
  execute format('select to_jsonb(t) from sgc.%I t where t.id = $1', p_tabla) into v_fila using p_id;
  if v_fila is null then raise exception 'No existe o no tienes acceso a ese registro.' using errcode = 'P0002'; end if;
  select jsonb_object_agg(key, v_fila -> key) into v_antes from jsonb_object_keys(p_cambios) key;
  if p_aplicar then
    for k in select jsonb_object_keys(p_cambios) loop
      v_set := v_set || format('%s%I = (jsonb_populate_record(null::sgc.%I, $2)).%I', case when v_set = '' then '' else ', ' end, k, p_tabla, k);
    end loop;
    execute format('update sgc.%I set %s where id = $1', p_tabla, v_set) using p_id, p_cambios;
    get diagnostics v_n = row_count;
    if v_n = 0 then raise exception 'No tienes permiso para editar ese registro.' using errcode = '42501'; end if;
  end if;
  return jsonb_build_object('tabla', p_tabla, 'id', p_id, 'aplicado', p_aplicar, 'antes', v_antes, 'despues', p_cambios);
end $$;

create or replace function sgc.crear_registro(p_tabla text, p_datos jsonb)
returns jsonb language plpgsql security invoker set search_path = sgc, pg_temp as $$
declare v_ok text[] := sgc._creacion_columnas(p_tabla); k text; v_cols text := ''; v_vals text := ''; v_id uuid;
begin
  if v_ok is null then raise exception 'Esa tabla no se puede crear desde Claude.' using errcode = '22023'; end if;
  if p_datos is null or jsonb_typeof(p_datos) <> 'object' or p_datos = '{}'::jsonb then raise exception 'Faltan los datos.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_datos) loop
    if k <> all (v_ok) then raise exception 'El campo % no se puede indicar al crear (permitidos: %).', k, array_to_string(v_ok, ', ') using errcode = '22023'; end if;
    v_cols := v_cols || case when v_cols = '' then '' else ', ' end || format('%I', k);
    v_vals := v_vals || case when v_vals = '' then '' else ', ' end || format('(jsonb_populate_record(null::sgc.%I, $1)).%I', p_tabla, k);
  end loop;
  execute format('insert into sgc.%I (%s) select %s returning id', p_tabla, v_cols, v_vals) into v_id using p_datos;
  return jsonb_build_object('tabla', p_tabla, 'id', v_id, 'creado', true);
end $$;

do $$
declare f text;
begin
  for f in select unnest(array['sgc.editar_registro(text,uuid,jsonb,boolean)','sgc.crear_registro(text,jsonb)'])
  loop
    execute format('revoke all on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated, service_role', f);
  end loop;
end $$;
