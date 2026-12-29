-- EN2: umbral proporcional, objetivo del taller, limpieza al cambiar de ciclo y pre-cita del checklist.
-- Termina en ROLLBACK.
begin;
do $$
declare v_admin uuid; v_veh uuid; v_pl uuid; v_m uuid; v_chk uuid; v_obj int; v_alerta text; v_faltan int;
begin
  update sgc.flota_config set valor = 500 where clave = 'umbral_precita_km';
  update sgc.flota_config set valor = 25 where clave = 'umbral_precita_horas';
  if sgc.mant_umbral_aviso(300, 'km') <> 100 then raise exception 'FALLA: 300 km debe avisar a 100'; end if;
  if sgc.mant_umbral_aviso(5000, 'km') <> 500 then raise exception 'FALLA: 5000 km debe avisar a 500'; end if;
  if sgc.mant_umbral_aviso(250, 'horas') <> 25 then raise exception 'FALLA: 250 h debe avisar a 25'; end if;

  select u.id into v_admin from sgc.usuarios u join sgc.usuarios_roles ur on ur.usuario_id = u.id
    join sgc.roles r on r.id = ur.rol_id where u.activo and r.codigo = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  select id into v_veh from sgc.vehiculos where activo limit 1;
  select id into v_pl from sgc.checklist_plantillas limit 1;
  update sgc.vehiculos set medida_uso = 'km', kilometraje = 356, km_ultimo_mantenimiento = null,
         intervalo_mantenimiento_km = 300, vencimiento_matricula = null, vencimiento_seguro = null, es_prueba = true
   where id = v_veh;

  insert into sgc.mantenimientos (vehiculo_id, tipo, descripcion, fecha, estado, kilometraje_al_mantenimiento)
  values (v_veh, 'preventivo', 'prueba en2', current_date, 'pendiente', 356) returning id into v_m;
  perform sgc.completar_mantenimiento(v_m, 356, 956);
  select proximo_mantenimiento_objetivo into v_obj from sgc.vehiculos where id = v_veh;
  if v_obj is distinct from 956 then raise exception 'FALLA: el objetivo no se copió (%)', v_obj; end if;

  v_chk := gen_random_uuid();
  perform sgc.registrar_checklist_vehiculo(v_chk, v_pl, v_veh, null, 'pre_uso', current_date, '{}'::jsonb, 800,
    '[]'::jsonb, '[]'::jsonb, null, null, now());
  select alerta_mantenimiento, km_faltan_mantenimiento into v_alerta, v_faltan from sgc.checklists_vehiculo where id = v_chk;
  if v_faltan <> 156 or v_alerta <> 'ok' then raise exception 'FALLA: a 800 km esperaba ok/156, salió %/%', v_alerta, v_faltan; end if;
  v_chk := gen_random_uuid();
  perform sgc.registrar_checklist_vehiculo(v_chk, v_pl, v_veh, null, 'pre_uso', current_date, '{}'::jsonb, 860,
    '[]'::jsonb, '[]'::jsonb, null, null, now());
  select alerta_mantenimiento into v_alerta from sgc.checklists_vehiculo where id = v_chk;
  if v_alerta <> 'pre_cita' then raise exception 'FALLA: a 860 km esperaba pre_cita, salió %', v_alerta; end if;

  -- Ciclo nuevo sin objetivo: se limpia.
  insert into sgc.mantenimientos (vehiculo_id, tipo, descripcion, fecha, estado, kilometraje_al_mantenimiento)
  values (v_veh, 'preventivo', 'prueba en2 b', current_date, 'completado', 860);
  select proximo_mantenimiento_objetivo into v_obj from sgc.vehiculos where id = v_veh;
  if v_obj is not null then raise exception 'FALLA: el objetivo viejo no se limpió (%)', v_obj; end if;
end $$;
rollback;
