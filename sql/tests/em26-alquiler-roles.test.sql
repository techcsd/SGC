-- Cada rol nuevo pasa alquiler_gestor() con una persona que solo tiene ese rol. Termina en ROLLBACK.
begin;
do $$
declare v_u uuid; r text;
begin
  select u.id into v_u from sgc.usuarios u where u.activo order by u.id limit 1;
  foreach r in array array['gerente_proyectos','gerente_produccion','subadmin'] loop
    delete from sgc.usuarios_roles where usuario_id = v_u;
    insert into sgc.usuarios_roles (usuario_id, rol_id) select v_u, id from sgc.roles where codigo = r;
    perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
    if not sgc.alquiler_gestor() then raise exception 'FALLA: % no es gestor de alquiler', r; end if;
  end loop;
end $$;
rollback;
