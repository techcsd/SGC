-- EM7b: borrar (suave), reenviar y asignar obra. Transacción con rollback.
begin;
do $$
declare
  a uuid := gen_random_uuid(); b uuid := gen_random_uuid(); c uuid := gen_random_uuid();
  v_ab uuid; v_ac uuid; v_m uuid; v_f uuid; v_f2 uuid; v_ok boolean; v_r record; v_p uuid; v_n int; v_cli uuid := gen_random_uuid();
begin
  insert into auth.users (id, instance_id, aud, role, email) values
    (a, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'a-em7b@t.test'),
    (b, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'b-em7b@t.test'),
    (c, '00000000-0000-0000-0000-000000000000', 'authenticated', 'authenticated', 'c-em7b@t.test');
  insert into sgc.usuarios (id, nombre, email, activo, es_prueba) values
    (a, 'A EM7b', 'a-em7b@t.test', true, true), (b, 'B EM7b', 'b-em7b@t.test', true, true), (c, 'C EM7b', 'c-em7b@t.test', true, true);

  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  v_ab := sgc.crear_conversacion_directa(b);
  v_ac := sgc.crear_conversacion_directa(c);
  v_m := sgc.enviar_mensaje(v_ab, 'hola B', null, null, null, gen_random_uuid()::text, null);

  -- reenviar a otra conversación mía; idempotente por client_msg_id
  v_f := sgc.reenviar_mensaje(v_m, v_ac, '11111111-1111-1111-1111-111111111111');
  v_f2 := sgc.reenviar_mensaje(v_m, v_ac, '11111111-1111-1111-1111-111111111111');
  if v_f is null or v_f <> v_f2 then raise exception 'EM7b: reenviar no es idempotente'; end if;
  select * into v_r from sgc.listar_mensajes(v_ac, null, 10) where id = v_f;
  if v_r.reenviado_de is distinct from v_m or v_r.contenido <> 'hola B' then raise exception 'EM7b: reenviado mal copiado %', v_r; end if;

  -- obra
  select id into v_p from sgc.proyectos limit 1;
  if v_p is not null then
    perform sgc.conversacion_asignar_obra(v_ab, v_p);
    select count(*) into v_n from sgc.listar_conversaciones() where id = v_ab and proyecto_id = v_p and proyecto_nombre is not null;
    if v_n <> 1 then raise exception 'EM7b: la obra no aparece en listar_conversaciones'; end if;
    perform sgc.conversacion_asignar_obra(v_ab, null);
  end if;

  -- B no puede borrar el mensaje de A
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', b, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform sgc.borrar_mensaje(v_m); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM7b: B pudo borrar un mensaje de A'; end if;
  reset role;

  -- A borra (idempotente) y la lectura lo enmascara
  perform set_config('request.jwt.claims', json_build_object('sub', a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  perform sgc.borrar_mensaje(v_m); perform sgc.borrar_mensaje(v_m);
  select * into v_r from sgc.listar_mensajes(v_ab, null, 10) where id = v_m;
  if v_r.deleted_at is null or v_r.contenido is not null then raise exception 'EM7b: el borrado no enmascara %', v_r; end if;
  begin perform sgc.reenviar_mensaje(v_m, v_ac, gen_random_uuid()); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM7b: reenvió un mensaje borrado'; end if;
  reset role;

  -- C no participa en AB: no puede reenviar desde AB
  perform set_config('request.jwt.claims', json_build_object('sub', c, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform sgc.reenviar_mensaje(v_f, v_ab, gen_random_uuid()); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM7b: C reenvió hacia una conversación ajena'; end if;
  reset role;
  raise notice 'EM7b: OK';
end $$;
rollback;
