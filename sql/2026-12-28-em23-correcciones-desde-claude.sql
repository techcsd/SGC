-- EM18 (N27), resto: corregir desde Claude/Compa una echada, la bitácora propia y los datos de un contrato de alquiler.
-- Siempre con «antes → después» (p_aplicar=false no escribe). Columnas de una lista cerrada.
-- Echada: solo texto (estación, notas, número de recibo). Galones, monto y kilometraje alimentan rendimiento y alertas: no se tocan.
-- Contrato: solo obra, fecha hasta y notas. La tarifa y los mínimos (dinero) no se tocan.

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
    when 'registros_combustible' then array['estacion','notas','numero_recibo']
    else null end
$$;

-- La bitácora no tiene UPDATE para authenticated: esta función solo deja corregir la PROPIA y de los últimos 7 días.
create or replace function sgc.bitacora_corregir(p_id uuid, p_cambios jsonb, p_aplicar boolean default true)
returns jsonb language plpgsql security definer set search_path = sgc, pg_temp as $$
declare
  v_ok constant text[] := array['comentarios','bloque_entrepiso','ingeniero_responsable','hora_fin_trabajo'];
  v_fila sgc.bitacoras; v_antes jsonb; v_nueva sgc.bitacoras; k text;
begin
  if auth.uid() is null or sgc.alquiler_es_externo() then raise exception 'No autorizado.' using errcode = '42501'; end if;
  if p_id is null or p_cambios is null or jsonb_typeof(p_cambios) <> 'object' or p_cambios = '{}'::jsonb then
    raise exception 'Indica qué campos cambiar.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if k <> all (v_ok) then raise exception 'El campo % no se puede corregir desde Claude (permitidos: %).', k, array_to_string(v_ok, ', ') using errcode = '22023'; end if;
  end loop;
  select * into v_fila from sgc.bitacoras where id = p_id and usuario_id = auth.uid();
  if not found then raise exception 'Solo puedes corregir tus propias bitácoras.' using errcode = '42501'; end if;
  if v_fila.fecha < (now() at time zone 'America/Santo_Domingo')::date - 7 then
    raise exception 'Solo se corrigen bitácoras de los últimos 7 días.' using errcode = '22023'; end if;
  select jsonb_object_agg(key, to_jsonb(v_fila) -> key) into v_antes from jsonb_object_keys(p_cambios) key;
  if p_aplicar then
    v_nueva := jsonb_populate_record(v_fila, p_cambios);
    update sgc.bitacoras set comentarios = v_nueva.comentarios, bloque_entrepiso = v_nueva.bloque_entrepiso,
      ingeniero_responsable = v_nueva.ingeniero_responsable, hora_fin_trabajo = v_nueva.hora_fin_trabajo
     where id = p_id;
  end if;
  return jsonb_build_object('tabla', 'bitacoras', 'id', p_id, 'aplicado', p_aplicar, 'antes', v_antes, 'despues', p_cambios);
end $$;

create or replace function sgc.alquiler_contrato_corregir(p_id uuid, p_cambios jsonb, p_aplicar boolean default true)
returns jsonb language plpgsql security definer set search_path = sgc, pg_temp as $$
declare
  v_ok constant text[] := array['obra_cliente','hasta','notas'];
  v_fila sgc.alquiler_contratos; v_antes jsonb; v_nueva sgc.alquiler_contratos; k text;
begin
  if auth.uid() is null or not sgc.alquiler_gestor() then raise exception 'Tu rol no puede editar contratos de alquiler.' using errcode = '42501'; end if;
  if p_id is null or p_cambios is null or jsonb_typeof(p_cambios) <> 'object' or p_cambios = '{}'::jsonb then
    raise exception 'Indica qué campos cambiar.' using errcode = '22023'; end if;
  for k in select jsonb_object_keys(p_cambios) loop
    if k <> all (v_ok) then raise exception 'El campo % no se puede editar desde Claude (permitidos: %).', k, array_to_string(v_ok, ', ') using errcode = '22023'; end if;
  end loop;
  select * into v_fila from sgc.alquiler_contratos where id = p_id;
  if not found then raise exception 'Ese contrato no existe.' using errcode = 'P0002'; end if;
  if v_fila.estado <> 'activo' then raise exception 'Solo se editan contratos activos.' using errcode = '22023'; end if;
  v_nueva := jsonb_populate_record(v_fila, p_cambios);
  if v_nueva.hasta is not null and v_nueva.hasta < v_fila.desde then
    raise exception 'La fecha «hasta» no puede ser anterior al inicio del contrato.' using errcode = '22023'; end if;
  select jsonb_object_agg(key, to_jsonb(v_fila) -> key) into v_antes from jsonb_object_keys(p_cambios) key;
  if p_aplicar then
    update sgc.alquiler_contratos set obra_cliente = v_nueva.obra_cliente, hasta = v_nueva.hasta, notas = v_nueva.notas where id = p_id;
  end if;
  return jsonb_build_object('tabla', 'alquiler_contratos', 'id', p_id, 'aplicado', p_aplicar, 'antes', v_antes, 'despues', p_cambios);
end $$;

revoke all on function sgc.bitacora_corregir(uuid, jsonb, boolean) from public, anon;
grant execute on function sgc.bitacora_corregir(uuid, jsonb, boolean) to authenticated, service_role;
revoke all on function sgc.alquiler_contrato_corregir(uuid, jsonb, boolean) from public, anon;
grant execute on function sgc.alquiler_contrato_corregir(uuid, jsonb, boolean) to authenticated, service_role;
