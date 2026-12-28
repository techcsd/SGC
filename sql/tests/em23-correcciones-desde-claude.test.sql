-- Prueba EM23 (con rollback): cada quien corrige solo lo suyo; la vista previa no escribe.
begin;
do $$
declare v_u uuid; v_otro uuid; v_p uuid; v_b uuid; v_vieja uuid; r jsonb; v_txt text; v_ok boolean;
begin
  select id into v_u from sgc.usuarios where activo order by created_at limit 1;
  select id into v_otro from sgc.usuarios where activo and id <> v_u order by created_at limit 1;
  select id into v_p from sgc.proyectos limit 1;
  insert into sgc.bitacoras (usuario_id, proyecto_id, fecha, tipo, comentarios, es_prueba)
    values (v_u, v_p, current_date - 1, 'parte_diario', 'antes', true) returning id into v_b;
  insert into sgc.bitacoras (usuario_id, proyecto_id, fecha, tipo, comentarios, es_prueba)
    values (v_u, v_p, current_date - 30, 'parte_diario', 'vieja', true) returning id into v_vieja;

  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  r := sgc.bitacora_corregir(v_b, '{"comentarios":"despues"}', false);
  select comentarios into v_txt from sgc.bitacoras where id = v_b;
  if v_txt <> 'antes' or r->'antes'->>'comentarios' <> 'antes' then raise exception 'la vista previa escribió'; end if;
  perform sgc.bitacora_corregir(v_b, '{"comentarios":"despues"}', true);
  select comentarios into v_txt from sgc.bitacoras where id = v_b;
  if v_txt <> 'despues' then raise exception 'no aplicó'; end if;

  v_ok := false; begin perform sgc.bitacora_corregir(v_vieja, '{"comentarios":"x"}', true); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'dejó corregir una bitácora de hace 30 días'; end if;
  v_ok := false; begin perform sgc.bitacora_corregir(v_b, '{"usuario_id":"x"}', true); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'dejó cambiar un campo no permitido'; end if;
  perform set_config('request.jwt.claims', json_build_object('sub', v_otro, 'role', 'authenticated')::text, true);
  v_ok := false; begin perform sgc.bitacora_corregir(v_b, '{"comentarios":"ajeno"}', true); exception when others then v_ok := true; end;
  if not v_ok then raise exception 'dejó corregir la bitácora de otra persona'; end if;

  if 'galones' = any(sgc._edicion_columnas('registros_combustible')) then raise exception 'galones no debe ser editable'; end if;
  raise notice 'em23 OK';
end $$;
rollback;
