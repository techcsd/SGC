-- EM10: AISLAMIENTO del usuario externo (obligatoria antes de prod) + reglas de negocio del alquiler.
-- Corre en una transacción y hace rollback. Solo dev/prod con datos de prueba; no deja nada.
begin;
do $$
declare
  v_ext uuid := gen_random_uuid(); v_veh uuid; v_cli uuid; v_con uuid; v_rol int; v_gest uuid;
  t record; n bigint; fugas text := ''; v_rep uuid; v_res jsonb; v_ok boolean;
  permitidas text[] := array['alquiler_contratos','alquiler_contrato_personas','alquiler_reportes_diarios','alquiler_combustible','alquiler_lecturas',
    -- referencia inofensiva que la app necesita para arrancar (ver em10b)
    'roles','app_versiones','app_module_order','notif_tipo','zonas_horarias','config_entorno','ayuda_contenido'];
begin
  select id into v_veh from sgc.vehiculos where estado = 'activo' limit 1;
  if v_veh is null then raise notice 'omitida: sin vehículo de fixture'; return; end if;
  select id into v_rol from sgc.roles where codigo = 'alquiler_externo';
  if v_rol is null then raise exception 'EM10: falta el rol alquiler_externo'; end if;

  -- Usuario externo de prueba
  insert into auth.users (id, instance_id, aud, role, email) values (v_ext, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ext-test@externo.constructorasd.com');
  insert into sgc.usuarios (id, nombre, email, activo, es_prueba) values (v_ext, 'Externo de prueba', 'ext-test@externo.constructorasd.com', true, true);
  insert into sgc.usuarios_roles (usuario_id, rol_id) values (v_ext, v_rol);

  -- Un contrato donde el externo es operador, creado como gestor (admin)
  select ur.usuario_id into v_gest from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where r.codigo = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_gest, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_cli := sgc.alquiler_cliente_guardar(null, 'Cliente de prueba EM10');
  v_con := sgc.alquiler_contrato_crear(v_veh, v_cli, 'Obra X', current_date - 3, null, 'cliente', 1500, 4, 'dia', 'cliente', 100.0, null);
  if (select estado from sgc.vehiculos where id = v_veh) <> 'alquilada' then raise exception 'EM10: el vehículo no quedó alquilada'; end if;
  begin perform sgc.alquiler_contrato_crear(v_veh, v_cli, 'Otra', current_date, null, 'csd', 1, null, null, 'cliente', 1, null); v_ok := false;
  exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM10: se pudo alquilar dos veces la misma máquina'; end if;
  perform sgc.alquiler_persona_asignar(v_con, v_ext, 'operador', true);
  reset role;

  -- ── AISLAMIENTO: como externo, ninguna tabla de sgc (salvo las del contrato) devuelve filas ──
  perform set_config('request.jwt.claims', json_build_object('sub', v_ext, 'role', 'authenticated')::text, true);
  set local role authenticated;
  for t in select c.relname from pg_class c join pg_namespace ns on ns.oid = c.relnamespace
            where ns.nspname = 'sgc' and c.relkind in ('r','v','m','p') and c.relname <> all (permitidas)
            order by 1
  loop
    begin
      execute format('select count(*) from sgc.%I', t.relname) into n;
      if n > 0 and t.relname not in ('usuarios','usuarios_roles','v_app_mi_contexto') then fugas := fugas || format(' %s(%s)', t.relname, n); end if;
    exception when others then null; -- sin permiso = aislado
    end;
  end loop;
  -- usuarios: solo puede verse a sí mismo
  select count(*) into n from sgc.usuarios where id <> v_ext;
  if n > 0 then fugas := fugas || format(' usuarios_ajenos(%s)', n); end if;
  select count(*) into n from sgc.usuarios_roles where usuario_id <> v_ext;
  if n > 0 then fugas := fugas || format(' usuarios_roles_ajenos(%s)', n); end if;
  -- v_app_mi_contexto (la app carga con ella los módulos del usuario): solo SU fila.
  begin
    select count(*) into n from sgc.v_app_mi_contexto where usuario_id <> v_ext;
    if n > 0 then fugas := fugas || format(' v_app_mi_contexto_ajenos(%s)', n); end if;
  exception when others then null;
  end;
  -- vehículos: ninguno directo
  select count(*) into n from sgc.vehiculos;
  if n > 0 then fugas := fugas || format(' vehiculos(%s)', n); end if;
  if fugas <> '' then raise exception 'EM10 AISLAMIENTO: el externo ve filas de:%', fugas; end if;

  -- Lo suyo sí: su contrato por RPC, sin tarifa ni estado de cuenta
  v_res := sgc.alquiler_mis_contratos();
  if jsonb_array_length(v_res) <> 1 then raise exception 'EM10: el externo debería ver 1 contrato, ve %', jsonb_array_length(v_res); end if;
  if v_res::text like '%tarifa%' then raise exception 'EM10: el externo no debe ver la tarifa'; end if;
  begin perform sgc.alquiler_estado_cuenta(v_con, current_date - 10, current_date); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM10: el externo no debe ver el estado de cuenta'; end if;
  begin perform sgc.alquiler_contrato_cerrar(v_con, 200, current_date); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM10: el externo no debe poder cerrar contratos'; end if;
  begin perform sgc.alquiler_reporte_revisar(gen_random_uuid(), 'aprobado'); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM10: el externo no debe poder aprobar'; end if;

  -- ── Reporte del día: validaciones ──
  begin perform sgc.alquiler_reporte_guardar(gen_random_uuid(), v_con, current_date + 1, '07:00', '16:00', 60, 100, 108, 'trabajo'); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM10: aceptó un día futuro'; end if;
  begin perform sgc.alquiler_reporte_guardar(gen_random_uuid(), v_con, current_date - 1, '07:00', '16:00', 60, 108, 100, 'trabajo'); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM10: aceptó horómetro final menor'; end if;
  begin perform sgc.alquiler_reporte_guardar(gen_random_uuid(), v_con, current_date - 20, '07:00', '16:00', 60, 100, 108, 'trabajo'); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM10: aceptó un día de hace más de 7 días'; end if;
  v_rep := sgc.alquiler_reporte_guardar('11111111-1111-1111-1111-111111111111', v_con, current_date - 1, '07:00', '16:00', 60, 100, 103, 'Excavación zanja', 'T-001');
  if sgc.alquiler_reporte_guardar('11111111-1111-1111-1111-111111111111', v_con, current_date - 1, '07:00', '16:00', 60, 100, 103, 'Excavación zanja', 'T-001') <> v_rep then
    raise exception 'EM10: client_uuid no es idempotente'; end if;
  reset role;

  -- ── Cobro: mínimo diario de 4 h, 3 h trabajadas => se factura 4 h × 1500 = 6000 ──
  perform set_config('request.jwt.claims', json_build_object('sub', v_gest, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_res := sgc.alquiler_estado_cuenta(v_con, current_date - 10, current_date);
  if (v_res->>'total')::numeric <> 0 then raise exception 'EM10: sin aprobar no debe cobrarse (total %)', v_res->>'total'; end if;
  perform sgc.alquiler_reporte_revisar(v_rep, 'aprobado');
  v_res := sgc.alquiler_estado_cuenta(v_con, current_date - 10, current_date);
  if (v_res->>'horas')::numeric <> 3 or (v_res->>'horas_facturables')::numeric <> 4 or (v_res->>'total')::numeric <> 6000 then
    raise exception 'EM10: cobro mal calculado: %', v_res; end if;

  -- ── Cierre: la máquina vuelve a activo y el externo queda sin acceso ──
  perform sgc.alquiler_contrato_cerrar(v_con, 103, current_date);
  reset role;
  if (select estado from sgc.vehiculos where id = v_veh) <> 'activo' then raise exception 'EM10: la máquina no volvió a activo'; end if;
  if (select activo from sgc.usuarios where id = v_ext) then raise exception 'EM10: el externo seguía activo tras cerrar'; end if;
  raise notice 'EM10 OK';
end $$;
rollback;
