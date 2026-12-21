-- EL-H1: conduce_asegurar_ruta sin vehículo ni asignación activa => error 'sin_vehiculo' (no not-null); con asignación activa crea la ruta con vehículo.
begin;
do $$
declare v_u uuid; v_cond uuid; v_veh uuid; v_s uuid; v_ruta uuid; v_ok boolean := false;
begin
  select ur.usuario_id into v_u from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where r.codigo = 'admin' limit 1;
  select id into v_cond from sgc.conductores
   where not exists (select 1 from sgc.vehiculo_asignaciones va where va.conductor_id = conductores.id and va.activa) limit 1;
  select id into v_veh from sgc.vehiculos limit 1;
  if v_cond is null or v_veh is null then raise notice 'omitida: sin datos de fixture'; return; end if;

  insert into sgc.salidas_inventario (estado, fecha, bodega_id, creado_por, conductor_id)
  values ('despachado', current_date, (select id from sgc.bodegas limit 1), v_u, v_cond) returning id into v_s;

  -- 1) sin vehículo: error claro
  begin
    perform sgc.conduce_asegurar_ruta(v_s);
  exception when sqlstate 'P0001' then
    if sqlerrm like 'sin_vehiculo%' then v_ok := true; else raise; end if;
  end;
  if not v_ok then raise exception 'FALLO: debía fallar con sin_vehiculo'; end if;

  -- 2) con asignación activa: crea la ruta con vehículo
  insert into sgc.vehiculo_asignaciones (vehiculo_id, conductor_id, activa, desde) values (v_veh, v_cond, true, now());
  v_ruta := sgc.conduce_asegurar_ruta(v_s);
  if v_ruta is null or (select vehiculo_id from sgc.rutas where id = v_ruta) is distinct from v_veh then
    raise exception 'FALLO: la ruta no quedó con el vehículo asignado';
  end if;
end $$;
rollback;
