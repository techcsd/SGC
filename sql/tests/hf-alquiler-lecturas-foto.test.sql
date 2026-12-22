-- HOTFIX alquiler: foto del horómetro + motivo → horas del día, vehículo actualizado, resumen. Transacción con rollback.
begin;
do $$
declare
  v_ext uuid := gen_random_uuid(); v_veh uuid; v_cli uuid; v_con uuid; v_rol int; v_gest uuid; v_res jsonb; v_ok boolean; v_km_antes int; v_h numeric; v_n int;
  v_t timestamptz := now();
begin
  select id into v_veh from sgc.vehiculos where estado = 'activo' and coalesce(km_ultimo_mantenimiento, 0) < 50 limit 1;
  if v_veh is null then raise notice 'omitida: sin vehículo de fixture'; return; end if;
  select id into v_rol from sgc.roles where codigo = 'alquiler_externo';
  insert into auth.users (id, instance_id, aud, role, email) values (v_ext, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ext-hf@externo.constructorasd.com');
  insert into sgc.usuarios (id, nombre, email, activo, es_prueba, es_externo) values (v_ext, 'Externo HF', 'ext-hf@externo.constructorasd.com', true, true, true);
  insert into sgc.usuarios_roles (usuario_id, rol_id) values (v_ext, v_rol);
  update sgc.vehiculos set kilometraje = 100 where id = v_veh;
  v_km_antes := 100;

  select ur.usuario_id into v_gest from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where r.codigo = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_gest, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_cli := sgc.alquiler_cliente_guardar(null, 'Cliente HF');
  v_con := sgc.alquiler_contrato_crear(v_veh, v_cli, 'Obra HF', current_date - 1, null, 'cliente', 1500, 4, 'dia', 'cliente', 100.0, null);
  perform sgc.alquiler_persona_asignar(v_con, v_ext, 'operador', true);
  reset role;

  -- Como el operador externo: 4 fotos del día (inicio, pausa de comida, reanudar, fin).
  perform set_config('request.jwt.claims', json_build_object('sub', v_ext, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := sgc.alquiler_lectura_registrar(gen_random_uuid(), v_con, 'inicio_dia', 100.0, 'x/1.jpg', 100.0, 0.95, v_t - interval '40 minutes');
  perform sgc.alquiler_lectura_registrar(gen_random_uuid(), v_con, 'pausa_comida', 103.5, 'x/2.jpg', 103.5, 0.9, v_t - interval '30 minutes');
  perform sgc.alquiler_lectura_registrar(gen_random_uuid(), v_con, 'reanudar', 103.5, 'x/3.jpg', null, null, v_t - interval '20 minutes');
  v_res := sgc.alquiler_lectura_registrar(gen_random_uuid(), v_con, 'fin_jornada', 108.0, 'x/4.jpg', 108.0, 0.97, v_t - interval '10 minutes');
  if (v_res->>'horas_dia')::numeric <> 8.0 then raise exception 'HF: horas del día esperadas 8.0, vino %', v_res; end if;
  -- idempotente por client_uuid
  declare u uuid := gen_random_uuid(); r1 jsonb; r2 jsonb; begin
    r1 := sgc.alquiler_lectura_registrar(u, v_con, 'combustible', 108.0, null, null, null, v_t - interval '5 minutes');
    r2 := sgc.alquiler_lectura_registrar(u, v_con, 'combustible', 108.0, null, null, null, v_t - interval '5 minutes');
    if r1->>'id' <> r2->>'id' then raise exception 'HF: no es idempotente'; end if;
  end;
  -- el horómetro no baja
  begin perform sgc.alquiler_lectura_registrar(null, v_con, 'pausa', 50.0, null, null, null, v_t - interval '2 minutes'); v_ok := false;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'HF: aceptó una lectura menor a la anterior'; end if;
  -- combustible: solo foto del horómetro + galones (sin conduce)
  perform sgc.alquiler_combustible_registrar(v_con, current_date, 20.5, 'cliente', null, null, 'x/5.jpg', 108.0, gen_random_uuid());
  -- el externo no ve el resumen de otros contratos pero sí el suyo; no ve tarifas
  v_res := sgc.alquiler_horas_resumen(null, 30);
  if jsonb_array_length(v_res) <> 1 then raise exception 'HF: el externo debe ver exactamente su contrato, vio %', jsonb_array_length(v_res); end if;
  if (v_res->0->>'horas_hoy')::numeric <> 8.0 then raise exception 'HF: horas_hoy incorrecto %', v_res->0->>'horas_hoy'; end if;
  if v_res->0 ? 'tarifa' then raise exception 'HF: el resumen filtra la tarifa'; end if;
  v_n := jsonb_array_length(sgc.alquiler_lecturas_de(v_con, 7));
  if v_n < 5 then raise exception 'HF: faltan lecturas (%)', v_n; end if;
  reset role;

  -- vehículo actualizado en Flota; reporte del día creado por_revisar con 8 h y 60 min... de comida = 10
  select kilometraje into v_n from sgc.vehiculos where id = v_veh;
  if v_n <> 108 then raise exception 'HF: el vehículo debía quedar en 108 h, está en %', v_n; end if;
  select horas_horometro into v_h from sgc.alquiler_reportes_diarios where contrato_id = v_con and fecha = (v_t at time zone 'America/Santo_Domingo')::date;
  if v_h is distinct from 8.0 then raise exception 'HF: el reporte diario debía tener 8 h, tiene %', v_h; end if;
  raise notice 'HF alquiler lecturas: OK';
end $$;
rollback;
