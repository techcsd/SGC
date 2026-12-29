-- EN1: completar un preventivo sin km falla en web; la app (APK vieja) sí completa y avisa al jefe de flota.
-- Termina en ROLLBACK.
begin;
do $$
declare v_admin uuid; v_jefe uuid; v_veh uuid; v_a uuid; v_b uuid; v_fallo boolean := false;
begin
  select u.id into v_admin from sgc.usuarios u join sgc.usuarios_roles ur on ur.usuario_id = u.id
    join sgc.roles r on r.id = ur.rol_id where u.activo and r.codigo = 'admin' limit 1;
  select u.id into v_jefe from sgc.usuarios u where u.activo and u.id <> v_admin order by u.id limit 1;
  update sgc.usuarios set es_prueba = false where id = v_jefe;
  insert into sgc.usuarios_roles (usuario_id, rol_id) select v_jefe, id from sgc.roles where codigo = 'jefe_flota'
    on conflict do nothing;
  select id into v_veh from sgc.vehiculos where activo limit 1;
  update sgc.vehiculos set es_prueba = false where id = v_veh;
  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);

  insert into sgc.mantenimientos (vehiculo_id, tipo, descripcion, fecha, estado, es_prueba)
  values (v_veh, 'preventivo', 'prueba en1', current_date, 'pendiente', false) returning id into v_a;
  begin
    perform sgc.completar_mantenimiento(v_a, null);
  exception when sqlstate '22023' then v_fallo := true;
  end;
  if not v_fallo then raise exception 'FALLA: la web completó un preventivo sin km'; end if;

  insert into sgc.mantenimientos (vehiculo_id, tipo, descripcion, fecha, estado, es_prueba)
  values (v_veh, 'preventivo', 'prueba en1 app', current_date, 'pendiente', false) returning id into v_b;
  perform sgc.completar_mantenimiento_app(v_b);
  if (select estado from sgc.mantenimientos where id = v_b) <> 'completado' then
    raise exception 'FALLA: la app no pudo completar sin km';
  end if;
  if not exists (select 1 from sgc.notificaciones n where to_jsonb(n)::text like '%/flota/mantenimientos?id=' || v_b || '%') then
    raise exception 'FALLA: no se avisó que el ciclo no avanzó';
  end if;
end $$;
rollback;
