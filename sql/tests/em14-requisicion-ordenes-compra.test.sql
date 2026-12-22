-- EM14: vincular/desvincular OC a una requisición por folio, idempotente, y rechazo sin permiso.
begin;
do $$
declare v_a uuid; v_s uuid; v_f bigint; r jsonb; n int; v_ok boolean;
begin
  select id, folio into v_s, v_f from sgc.solicitudes_material order by created_at desc limit 1;
  if v_s is null then raise notice 'omitida: sin requisiciones'; return; end if;
  select ur.usuario_id into v_a from sgc.usuarios_roles ur join sgc.roles ro on ro.id = ur.rol_id where ro.codigo = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_a, 'role', 'authenticated')::text, true);
  set local role authenticated;
  r := sgc.requisicion_vincular_oc('REQ-' || lpad(v_f::text, 6, '0'), array['p99998', ' P99999 ']);
  perform sgc.requisicion_vincular_oc(v_f::text, array['P99998']);  -- idempotente
  r := sgc.requisicion_ordenes_de(v_s::text);
  select jsonb_array_length(r->'ordenes') into n;
  if n <> 2 then raise exception 'EM14: debían ser 2 órdenes y hay %', n; end if;
  begin perform sgc.requisicion_vincular_oc(v_s::text, array['mal nombre!']); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM14: aceptó un número de orden inválido'; end if;
  perform sgc.requisicion_desvincular_oc(v_s::text, 'p99998');
  select jsonb_array_length(sgc.requisicion_ordenes_de(v_s::text)->'ordenes') into n;
  if n <> 1 then raise exception 'EM14: tras desvincular debía quedar 1 (hay %)', n; end if;
  reset role;
  -- sin sesión / sin permiso
  perform set_config('request.jwt.claims', json_build_object('sub', gen_random_uuid(), 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform sgc.requisicion_vincular_oc(v_s::text, array['P11111']); v_ok := false; exception when others then v_ok := true; end;
  if not v_ok then raise exception 'EM14: un usuario sin permiso pudo vincular'; end if;
  reset role;
end $$;
rollback;
