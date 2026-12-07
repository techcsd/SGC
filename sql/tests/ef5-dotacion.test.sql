-- Pruebas EF5 dotación (DEV, empleado es_prueba). Termina en excepción 'RESULT: ...' (rollback).
do $$
declare
  admin_id uuid := '04a1547b-8e10-447d-89be-6248019c254b';
  sin_rrhh uuid := '00386592-6217-4104-b8f9-84b51463338b';
  emp uuid; acta uuid; n int; r record; res jsonb := '{}'::jsonb;
begin
  insert into sgc.empleados (cedula, nombre, apellido, cargo, departamento, fecha_ingreso, tipo_contrato, salario, es_prueba) values ('999-0000000-0', 'Prueba', 'Dotacion', 'Obrero', 'Obra', current_date, 'indefinido', 1, true) returning id into emp;
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;

  acta := sgc.dotacion_registrar_entrega(emp,
    jsonb_build_array(
      jsonb_build_object('item_nombre', 'Casco', 'categoria', 'casco', 'cantidad', 1),
      jsonb_build_object('item_nombre', 'Camisa', 'categoria', 'uniforme', 'cantidad', 3, 'talla', 'L'),
      jsonb_build_object('item_nombre', 'Botas', 'categoria', 'EPP', 'cantidad', 1, 'talla', '42')),
    'Entrega inicial', 'Prueba Dotacion', current_date);
  select count(*) into n from sgc.empleado_asignaciones where acta_id = acta;
  res := res || jsonb_build_object('feliz_renglones', n);
  select cantidad, talla into r from sgc.empleado_asignaciones where acta_id = acta and item_nombre = 'Camisa';
  res := res || jsonb_build_object('camisa_cant', r.cantidad, 'camisa_talla', r.talla);
  select count(*) into n from sgc.empleado_asignacion_eventos ev join sgc.empleado_asignaciones a on a.id = ev.asignacion_id where a.acta_id = acta;
  res := res || jsonb_build_object('eventos', n);

  -- atomicidad: un renglón inválido revierte TODA la entrega
  begin
    perform sgc.dotacion_registrar_entrega(emp, jsonb_build_array(jsonb_build_object('item_nombre', 'OK', 'cantidad', 1), jsonb_build_object('item_nombre', 'Mal', 'cantidad', 0)));
    res := res || '{"atomica":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('atomica', sqlerrm); end;
  select count(*) into n from sgc.dotacion_actas where empleado_id = emp;
  res := res || jsonb_build_object('actas_tras_fallo', n);
  begin perform sgc.dotacion_registrar_entrega(emp, '[]'::jsonb); res := res || '{"vacia":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('vacia', sqlerrm); end;

  perform sgc.dotacion_acta_adjuntar(acta, 'asignaciones/x/acta.pdf');
  select archivo_firmado into r from sgc.dotacion_actas where id = acta;
  res := res || jsonb_build_object('adjunto', r.archivo_firmado);

  -- permisos: usuario sin RRHH no puede registrar ni ver
  perform set_config('request.jwt.claim.sub', sin_rrhh::text, true);
  begin perform sgc.dotacion_registrar_entrega(emp, jsonb_build_array(jsonb_build_object('item_nombre', 'X', 'cantidad', 1))); res := res || '{"permiso":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('permiso', sqlerrm); end;
  select count(*) into n from sgc.dotacion_actas where id = acta;
  res := res || jsonb_build_object('sin_rrhh_ve_acta', n);
  reset role;
  raise exception 'RESULT: %', res;
end $$;
