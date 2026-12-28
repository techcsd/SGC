-- EM27: un gestor pone como operador a una persona de la empresa sin módulo `alquiler`; esa persona ve la máquina y no
-- puede asignar a nadie. Termina en ROLLBACK.
begin;
do $$
declare v_gestor uuid; v_chofer uuid; v_cli uuid; v_con uuid; v_fallo boolean := false;
begin
  select u.id into v_gestor from sgc.usuarios u join sgc.usuarios_roles ur on ur.usuario_id = u.id join sgc.roles r on r.id = ur.rol_id
   where u.activo and r.codigo = 'admin' limit 1;
  select u.id into v_chofer from sgc.usuarios u where u.activo and u.id <> v_gestor order by u.id limit 1;
  delete from sgc.usuarios_roles where usuario_id = v_chofer;
  insert into sgc.usuarios_roles (usuario_id, rol_id) select v_chofer, id from sgc.roles where codigo = 'chofer_transportista';

  insert into sgc.clientes (nombre) values ('Cliente prueba em27') returning id into v_cli;
  select c.id into v_con from sgc.alquiler_contratos c where c.estado = 'activo' limit 1;
  if v_con is null then
    insert into sgc.alquiler_contratos (vehiculo_id, cliente_id, desde, opera, tarifa_hora, horometro_entrega)
    select v.id, v_cli, current_date, 'csd', 0, 0 from sgc.vehiculos v limit 1 returning id into v_con;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_gestor, 'role', 'authenticated')::text, true);
  perform sgc.alquiler_persona_asignar(v_con, v_chofer, 'operador', false);

  perform set_config('request.jwt.claims', json_build_object('sub', v_chofer, 'role', 'authenticated')::text, true);
  if sgc.alquiler_gestor() then raise exception 'FALLA: el operador quedó como gestor'; end if;
  if not exists (select 1 from jsonb_array_elements(sgc.alquiler_mis_contratos()) x where x->>'id' = v_con::text and x->>'papel' like '%operador%') then
    raise exception 'FALLA: el operador no ve su contrato'; end if;
  begin
    perform sgc.alquiler_persona_asignar(v_con, v_chofer, 'operador', false);
  exception when insufficient_privilege then v_fallo := true;
  end;
  if not v_fallo then raise exception 'FALLA: un no-gestor pudo asignar'; end if;
end $$;
rollback;
