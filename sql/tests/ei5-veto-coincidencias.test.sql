-- Prueba EI5: el veto bloquea por documento, dígitos, nombre (cualquier orden/acentos) y teléfono; excepción deja pasar;
-- prueba/real separados. Corre en DEV dentro de una transacción (rollback). Falla con RAISE EXCEPTION 'FALLO: ...'.
begin;
do $$
declare
  v_proy uuid; v_prueba boolean; v_veto uuid; v_msg text; v_det text; r record; n int;
  v_doc constant text := '00177700011';
begin
  select id, coalesce(es_prueba,false) into v_proy, v_prueba from sgc.proyectos order by created_at limit 1;
  if v_proy is null then raise exception 'FALLO: no hay proyectos en este entorno para probar'; end if;

  insert into sgc.personal_obra_vetos (doc_normalizado, doc_tipo, nombre, apellido, documento_numero, categoria, motivo, es_prueba, tel_normalizado)
  values (sgc.doc_normalizado('cedula', v_doc), 'cedula', 'Zeferino Ñoño', 'Vetadísimo', v_doc, 'otro', 'motivo de prueba para EI5 suficiente', v_prueba, sgc._veto_tel_norm('(809) 555-0199'))
  returning id into v_veto;

  -- 1) por documento exacto
  select count(*) into n from sgc.veto_coincidencias('cedula', v_doc, null, null, null, v_prueba);
  if n < 1 then raise exception 'FALLO: no coincidió por documento'; end if;
  -- 2) mismos dígitos con otro tipo de documento
  select count(*) into n from sgc.veto_coincidencias('pasaporte', '001-7770001-1', null, null, null, v_prueba) where dato in ('documento','documento_digitos');
  if n < 1 then raise exception 'FALLO: no coincidió por dígitos con otro tipo'; end if;
  -- 3) nombre: orden invertido y acentos distintos
  select count(*) into n from sgc.veto_coincidencias('cedula', '99999999999', 'vetadisimo', 'ZEFERINO NONO', null, v_prueba) where dato = 'nombre';
  if n < 1 then raise exception 'FALLO: no coincidió por nombre (orden/acentos)'; end if;
  -- 3b) un solo nombre NO identifica
  select count(*) into n from sgc.veto_coincidencias('cedula', '99999999999', 'Zeferino', null, null, v_prueba) where dato = 'nombre';
  if n > 0 then raise exception 'FALLO: un nombre suelto no debe bloquear'; end if;
  -- 4) teléfono con formato distinto
  select count(*) into n from sgc.veto_coincidencias('cedula', '99999999999', 'Otro', 'Distinto', '809-555-0199', v_prueba) where dato = 'telefono';
  if n < 1 then raise exception 'FALLO: no coincidió por teléfono'; end if;
  -- 5) prueba/real separados
  select count(*) into n from sgc.veto_coincidencias('cedula', v_doc, null, null, null, not v_prueba);
  if n > 0 then raise exception 'FALLO: un veto de un tipo bloqueó al otro (prueba/real)'; end if;

  -- 6) el trigger bloquea el INSERT por nombre aunque el documento sea otro, y dice qué dato coincidió (sin motivo)
  begin
    insert into sgc.personal_obra (proyecto_id, nombre, apellido, nacionalidad, tipo_documento, documento_numero, es_prueba)
    values (v_proy, 'Vetadisimo', 'Zeferino Nono', 'dominicano', 'cedula', '99988877766', v_prueba);
    raise exception 'FALLO: el trigger dejó pasar a una persona vetada por nombre';
  exception when others then
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
    if v_msg <> 'persona_vetada' then raise exception 'FALLO inesperado: % / %', v_msg, v_det; end if;
    if v_det is null or v_det not like 'coincide:%nombre%' then raise exception 'FALLO: el detalle no dice qué coincidió: %', v_det; end if;
    if v_det like '%motivo de prueba%' then raise exception 'FALLO: el trigger reveló el motivo'; end if;
  end;

  -- 7) por teléfono
  begin
    insert into sgc.personal_obra (proyecto_id, nombre, apellido, nacionalidad, tipo_documento, documento_numero, telefono, es_prueba)
    values (v_proy, 'Alguien', 'Mas', 'dominicano', 'cedula', '88877766655', '+1 809 555 0199', v_prueba);
    raise exception 'FALLO: el trigger dejó pasar por teléfono';
  exception when others then
    get stacked diagnostics v_msg = message_text, v_det = pg_exception_detail;
    if v_msg <> 'persona_vetada' or v_det not like 'coincide:%telefono%' then raise exception 'FALLO teléfono: % / %', v_msg, v_det; end if;
  end;

  -- 8) con excepción («es otra persona») deja pasar esa persona
  insert into sgc.personal_obra_veto_excepciones (veto_id, doc_normalizado, nombre_norm, motivo)
  values (v_veto, sgc.doc_normalizado('cedula', '99988877766'), sgc._veto_nombre_key('Vetadisimo', 'Zeferino Nono'), 'es un homónimo, verificado en persona');
  insert into sgc.personal_obra (proyecto_id, nombre, apellido, nacionalidad, tipo_documento, documento_numero, es_prueba)
  values (v_proy, 'Vetadisimo', 'Zeferino Nono', 'dominicano', 'cedula', '99988877766', v_prueba);

  raise notice 'EI5 OK';
end $$;
rollback;
