-- EM18: editar_registro devuelve antes→después sin escribir (p_aplicar=false), aplica con RLS, rechaza columnas fuera de lista y usuarios sin permiso.
begin;
do $$
declare v_a uuid; v_id uuid; r jsonb; v_ok boolean; v_nota text;
begin
  select id into v_id from sgc.vehiculos limit 1;
  if v_id is null then raise notice 'omitida: sin vehículos'; return; end if;
  select ur.usuario_id into v_a from sgc.usuarios_roles ur join sgc.roles ro on ro.id = ur.rol_id where ro.codigo = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  select notas into v_nota from sgc.vehiculos where id = v_id;
  r := sgc.editar_registro('vehiculos', v_id, '{"notas":"EM18 prueba"}'::jsonb, false);
  if (select notas from sgc.vehiculos where id = v_id) is distinct from v_nota then raise exception 'EM18: p_aplicar=false escribió'; end if;
  if r->'despues'->>'notas' <> 'EM18 prueba' or not (r->'antes' ? 'notas') then raise exception 'EM18: diff mal formado %', r; end if;
  perform sgc.editar_registro('vehiculos', v_id, '{"notas":"EM18 prueba"}'::jsonb, true);
  if (select notas from sgc.vehiculos where id = v_id) <> 'EM18 prueba' then raise exception 'EM18: no aplicó'; end if;
  begin perform sgc.editar_registro('vehiculos', v_id, '{"estado":"baja"}'::jsonb, true); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM18: aceptó editar el estado (fuera de lista)'; end if;
  begin perform sgc.editar_registro('usuarios', v_id, '{"nombre":"x"}'::jsonb, true); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM18: aceptó una tabla fuera de lista'; end if;
  reset role;
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform sgc.editar_registro('vehiculos', v_id, '{"notas":"intruso"}'::jsonb, true); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM18: un usuario sin permiso pudo editar'; end if;
  reset role;
end $$;
rollback;
