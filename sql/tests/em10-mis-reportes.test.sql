-- alquiler_mis_reportes: el externo de un contrato no ve los reportes de otro (0 filas).
begin;
do $$
declare v_ext uuid := gen_random_uuid(); v_rol int; v_a uuid; v_b uuid; v_n int;
begin
  select id into v_rol from sgc.roles where codigo = 'alquiler_externo';
  select id into v_a from sgc.alquiler_contratos where estado='activo' limit 1;
  select id into v_b from sgc.alquiler_contratos where id <> v_a limit 1;
  if v_a is null or v_b is null then raise notice 'omitida: faltan 2 contratos'; return; end if;
  insert into auth.users (id, instance_id, aud, role, email) values (v_ext, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'ext-mr@externo.constructorasd.com');
  insert into sgc.usuarios (id, nombre, email, activo, es_prueba, es_externo) values (v_ext, 'Externo MR', 'ext-mr@externo.constructorasd.com', true, true, true);
  insert into sgc.usuarios_roles (usuario_id, rol_id) values (v_ext, v_rol);
  insert into sgc.alquiler_contrato_personas (contrato_id, usuario_id, papel, externo, activo) values (v_a, v_ext, 'operador', true, true);
  perform set_config('request.jwt.claims', json_build_object('sub', v_ext, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_n := jsonb_array_length(sgc.alquiler_mis_reportes(v_b, 14));
  if v_n <> 0 then raise exception 'MR: el externo vio % reportes de otro contrato', v_n; end if;
  perform sgc.alquiler_mis_reportes(v_a, 14);
  reset role;
  raise notice 'MR: OK';
end $$;
rollback;
