-- EO2: el ingreso se crea solo para altas nuevas; lo automático se marca solo; el propio empleado solo marca
-- el bloque 4; un tercero no ve ni marca. Termina en ROLLBACK.
begin;
do $$
declare
  v_rrhh uuid; v_emp_u uuid; v_otro uuid; v_emp uuid; v_viejo uuid; v_d jsonb; v_b1 uuid; v_b4 uuid; n int; v_fallo boolean;
begin
  select id into v_rrhh from sgc.usuarios where activo and fusionado_en is null order by id limit 1;
  select id into v_emp_u from sgc.usuarios u where activo and id <> v_rrhh
     and not exists (select 1 from sgc.empleados e where e.usuario_id = u.id) order by id limit 1;
  select id into v_otro from sgc.usuarios where activo and id not in (v_rrhh, v_emp_u) order by id limit 1;
  update sgc.usuarios set es_prueba = false, email = 'eo2-test@constructorasd.com' where id = v_emp_u;
  delete from sgc.usuarios_roles where usuario_id in (v_rrhh, v_emp_u, v_otro);
  insert into sgc.usuarios_roles (usuario_id, rol_id) select v_rrhh, id from sgc.roles where codigo = 'admin';
  insert into sgc.usuarios_roles (usuario_id, rol_id) select v_emp_u, id from sgc.roles where codigo = 'capataz';

  insert into sgc.empleados (cedula, nombre, apellido, cargo, fecha_ingreso, salario, tipo_contrato, usuario_id,
                             contacto_emergencia_nombre, contacto_emergencia_telefono)
  values ('999-0000001-1', 'Prueba', 'Ingreso', 'Capataz', current_date, 1, 'indefinido', v_emp_u, 'Ana', '8090000000')
  returning id into v_emp;
  insert into sgc.empleados (cedula, nombre, apellido, cargo, fecha_ingreso, salario, tipo_contrato)
  values ('999-0000002-2', 'Prueba', 'Antiguo', 'Capataz', current_date - 400, 1, 'indefinido')
  returning id into v_viejo;
  if not exists (select 1 from sgc.rrhh_ingresos where empleado_id = v_emp) then raise exception 'FALLA: alta nueva sin ingreso'; end if;
  if exists (select 1 from sgc.rrhh_ingresos where empleado_id = v_viejo) then raise exception 'FALLA: creó ingreso retroactivo'; end if;

  -- Contratar un candidato con empleado_id abre el ingreso.
  insert into sgc.rrhh_candidatos (nombre, etapa, empleado_id) values ('Prueba Antiguo', 'contratado', v_viejo);
  if not exists (select 1 from sgc.rrhh_ingresos where empleado_id = v_viejo and origen = 'candidato') then
    raise exception 'FALLA: contratar no abrió el ingreso';
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_emp_u, 'role', 'authenticated')::text, true);
  v_d := sgc.rrhh_ingreso_detalle(null);
  if not (v_d->>'existe')::boolean or not (v_d->>'es_propio')::boolean then raise exception 'FALLA: el empleado no ve lo suyo: %', v_d; end if;
  select count(*) into n from jsonb_array_elements(v_d->'items') x
   where x->>'clave' in ('contacto_emergencia', 'correo', 'usuario_sgc') and x->>'estado' = 'completado' and x->>'origen' = 'auto';
  if n <> 3 then raise exception 'FALLA: esperaba 3 automáticos, hay %', n; end if;
  if exists (select 1 from jsonb_array_elements(v_d->'items') x where x->>'clave' = 'odoo') then
    raise exception 'FALLA: un capataz no lleva Odoo';
  end if;

  select (x->>'id')::uuid into v_b4 from jsonb_array_elements(v_d->'items') x where x->>'clave' = 'sgc';
  select (x->>'id')::uuid into v_b1 from jsonb_array_elements(v_d->'items') x where x->>'clave' = 'cedula';
  v_d := sgc.rrhh_ingreso_marcar(v_b4, 'completado');
  if not exists (select 1 from jsonb_array_elements(v_d->'items') x where x->>'clave' = 'sgc' and x->>'estado' = 'completado') then
    raise exception 'FALLA: no quedó visto';
  end if;
  v_fallo := false;
  begin perform sgc.rrhh_ingreso_marcar(v_b1, 'completado'); exception when sqlstate '42501' then v_fallo := true; end;
  if not v_fallo then raise exception 'FALLA: el empleado marcó un punto del bloque 1'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_otro, 'role', 'authenticated')::text, true);
  v_fallo := false;
  begin perform sgc.rrhh_ingreso_detalle(v_emp); exception when sqlstate '42501' then v_fallo := true; end;
  if not v_fallo then raise exception 'FALLA: un tercero vio el ingreso'; end if;
  v_fallo := false;
  begin perform sgc.rrhh_ingreso_marcar(v_b4, 'pendiente'); exception when sqlstate '42501' then v_fallo := true; end;
  if not v_fallo then raise exception 'FALLA: un tercero marcó'; end if;
  v_fallo := false;
  begin perform sgc.rrhh_ingresos_listar(); exception when sqlstate '42501' then v_fallo := true; end;
  if not v_fallo then raise exception 'FALLA: un tercero listó'; end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_rrhh, 'role', 'authenticated')::text, true);
  v_d := sgc.rrhh_ingreso_marcar(v_b1, 'no_aplica', null, 'prueba');
  if (v_d->>'total')::int <> jsonb_array_length(v_d->'items') - 1 then raise exception 'FALLA: no_aplica no sale del total'; end if;
  if not exists (select 1 from jsonb_array_elements(sgc.rrhh_ingresos_listar()) x where (x->>'empleado_id')::uuid = v_emp) then
    raise exception 'FALLA: no sale en la lista';
  end if;
  if sgc.rrhh_ingreso_pedir_drive(v_emp, array['Obras']) <> sgc.rrhh_ingreso_pedir_drive(v_emp, array['Obras', 'Planos']) then
    raise exception 'FALLA: duplicó la tarea de Drive';
  end if;
end $$;
rollback;
