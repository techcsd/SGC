-- EM-H12: conduce sin vehículo ni asignación; con p_vehiculo_id crea la ruta con ESE vehículo; vehículo inexistente falla; una sola versión.
begin;
do $$
declare v_u uuid; v_cond uuid; v_veh uuid; v_s uuid; v_ruta uuid; n int; v_ok boolean := false;
begin
  select count(*) into n from pg_proc where pronamespace='sgc'::regnamespace and proname in ('conduce_asegurar_ruta','aceptar_transferencia_conduce');
  if n <> 2 then raise exception 'FALLO: debe haber 1 versión de cada función (hay %)', n; end if;
  select ur.usuario_id into v_u from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where r.codigo = 'admin' limit 1;
  select id into v_cond from sgc.conductores
   where not exists (select 1 from sgc.vehiculo_asignaciones va where va.conductor_id = conductores.id and va.activa) limit 1;
  select id into v_veh from sgc.vehiculos limit 1;
  if v_cond is null or v_veh is null then raise notice 'omitida: sin datos de fixture'; return; end if;
  insert into sgc.salidas_inventario (estado, fecha, bodega_id, creado_por, conductor_id)
  values ('despachado', current_date, (select id from sgc.bodegas limit 1), v_u, v_cond) returning id into v_s;
  begin perform sgc.conduce_asegurar_ruta(v_s, gen_random_uuid());
  exception when sqlstate 'P0001' then v_ok := true; end;
  if not v_ok then raise exception 'FALLO: vehículo inexistente debía fallar'; end if;
  v_ruta := sgc.conduce_asegurar_ruta(v_s, v_veh);
  if (select vehiculo_id from sgc.rutas where id = v_ruta) is distinct from v_veh then raise exception 'FALLO: la ruta no quedó con el vehículo elegido'; end if;
end $$;
rollback;
