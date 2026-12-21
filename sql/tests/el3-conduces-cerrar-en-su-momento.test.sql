-- EL3.4: permiso, motivo, tope, idempotencia y que NO toca stock. Todo en transacción con rollback (solo dev/fixtures propios).
-- Falla con RAISE EXCEPTION 'FALLO: ...'.
begin;
do $$
declare
  v_admin uuid; v_sin uuid; v_s uuid; v_n int; v_estado text; v_stock_a numeric; v_stock_d numeric; v_hecho boolean;
begin
  select ur.usuario_id into v_admin from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where r.codigo = 'admin' limit 1;
  select u.id into v_sin from sgc.usuarios u
   where not exists (select 1 from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
                      where ur.usuario_id = u.id and (r.codigo = 'admin' or 'inventario' = any (r.modulos))) limit 1;
  if v_admin is null then raise exception 'FALLO: no hay admin para la prueba'; end if;

  insert into sgc.salidas_inventario (estado, es_prueba, fecha, bodega_id, creado_por) values ('despachado', false, current_date, (select id from sgc.bodegas limit 1), v_admin) returning id into v_s;
  select coalesce(sum(cantidad), 0) into v_stock_a from sgc.stock_por_bodega;

  -- 1) sin permiso
  if v_sin is not null then
    perform set_config('request.jwt.claims', json_build_object('sub', v_sin, 'role', 'authenticated')::text, true);
    set local role authenticated;
    begin
      perform sgc.conduces_cerrar_en_su_momento(array[v_s], null, 'motivo largo suficiente');
      raise exception 'FALLO: un usuario sin permiso pudo cerrar';
    exception when insufficient_privilege then null; end;
    reset role;
  end if;

  perform set_config('request.jwt.claims', json_build_object('sub', v_admin, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 2) motivo corto
  begin
    perform sgc.conduces_cerrar_en_su_momento(array[v_s], null, 'corto');
    raise exception 'FALLO: aceptó motivo corto';
  exception when sqlstate 'P0001' then null; end;

  -- 3) tope 100
  begin
    perform sgc.conduces_cerrar_en_su_momento((select array_agg(gen_random_uuid()) from generate_series(1, 101)), null, 'motivo largo suficiente');
    raise exception 'FALLO: aceptó más de 100';
  exception when sqlstate 'P0001' then null; end;

  -- 4) cierra bien, sin tocar stock
  v_n := sgc.conduces_cerrar_en_su_momento(array[v_s], current_date - 5, 'Se entregó en su momento, sin confirmar');
  if v_n <> 1 then raise exception 'FALLO: debía cerrar 1, cerró %', v_n; end if;
  select estado into v_estado from sgc.salidas_inventario where id = v_s;
  if v_estado <> 'entregado' then raise exception 'FALLO: estado % (esperado entregado)', v_estado; end if;
  reset role;
  select coalesce(sum(cantidad), 0) into v_stock_d from sgc.stock_por_bodega;
  if v_stock_a <> v_stock_d then raise exception 'FALLO: el cierre movió stock (% -> %)', v_stock_a, v_stock_d; end if;

  -- 5) idempotencia: cerrarlo otra vez falla (ya no está pendiente) y no duplica
  set local role authenticated;
  begin
    perform sgc.conduces_cerrar_en_su_momento(array[v_s], null, 'Se entregó en su momento, sin confirmar');
    raise exception 'FALLO: cerró dos veces';
  exception when sqlstate 'P0001' then null; end;
  reset role;
  if (select count(*) from sgc.auditoria where registro_id = v_s::text and cambios->>'accion' = 'cerrar_conduce_en_su_momento') <> 1 then
    raise exception 'FALLO: auditoría esperada 1 fila';
  end if;
end $$;
rollback;
