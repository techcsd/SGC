-- Prueba EJ6: contrato firmado → alta sola (sin duplicados); descargo firmado → baja; RPC exigen el permiso; asegurado exige póliza.
-- Corre en DEV dentro de una transacción (rollback). Falla con RAISE EXCEPTION 'FALLO: ...'.
begin;
do $$
declare v_p uuid; v_u uuid; n int; v_alta uuid; v_doc uuid; v_msg text;
begin
  select id into v_p from sgc.personal_obra where coalesce(es_prueba,false) = false limit 1;
  if v_p is null then select id into v_p from sgc.personal_obra limit 1; end if;
  if v_p is null then raise exception 'FALLO: no hay personal_obra para probar'; end if;
  select id into v_u from sgc.usuarios limit 1;
  delete from sgc.personal_aseguramiento_solicitudes where personal_id = v_p;

  -- 1) contrato firmado crea UNA alta; un segundo contrato firmado no duplica
  insert into sgc.personal_documentos (personal_id, categoria, estado, generado_por, firmado_por, firmado_at) values (v_p, 'contrato_obra', 'firmado', v_u, v_u, now());
  insert into sgc.personal_documentos (personal_id, categoria, estado, generado_por, firmado_por, firmado_at) values (v_p, 'contrato_obra', 'firmado', v_u, v_u, now());
  select count(*) into n from sgc.personal_aseguramiento_solicitudes where personal_id = v_p and tipo = 'alta';
  if n <> 1 then raise exception 'FALLO: debía haber 1 alta abierta, hay %', n; end if;
  select id into v_alta from sgc.personal_aseguramiento_solicitudes where personal_id = v_p and tipo = 'alta';

  -- 2) un descargo firmado crea la baja; carta de renuncia firmada no duplica
  insert into sgc.personal_documentos (personal_id, categoria, estado, generado_por) values (v_p, 'descargo_csd', 'generado', v_u) returning id into v_doc;
  update sgc.personal_documentos set estado = 'firmado', firmado_por = v_u, firmado_at = now() where id = v_doc;
  insert into sgc.personal_documentos (personal_id, categoria, estado, generado_por, firmado_por, firmado_at) values (v_p, 'carta_renuncia', 'firmado', v_u, v_u, now());
  select count(*) into n from sgc.personal_aseguramiento_solicitudes where personal_id = v_p and tipo = 'baja';
  if n <> 1 then raise exception 'FALLO: debía haber 1 baja abierta, hay %', n; end if;

  -- 3) sin el permiso, las RPC niegan (usuario sin roles)
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  set local role authenticated;
  begin perform * from sgc.aseguramiento_bandeja(); raise exception 'FALLO: la bandeja respondió a un usuario sin permiso';
  exception when insufficient_privilege then null; end;
  begin perform sgc.aseguramiento_actualizar(v_alta, 'enviado'); raise exception 'FALLO: actualizar respondió a un usuario sin permiso';
  exception when insufficient_privilege then null; end;
  reset role;

  -- 4) como admin: asegurado exige póliza y aseguradora; con ellas actualiza el expediente
  select ur.usuario_id into v_u from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id where r.codigo = 'admin' limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  set local role authenticated;
  begin perform sgc.aseguramiento_actualizar(v_alta, 'asegurado'); raise exception 'FALLO: asegurado sin póliza debía fallar';
  exception when sqlstate '22023' then null; end;
  perform sgc.aseguramiento_actualizar(v_alta, 'asegurado', 'POL-123', 'Aseguradora X', current_date + 365);
  reset role;
  if (select aseguramiento_estado from sgc.personal_obra where id = v_p) <> 'asegurado' then raise exception 'FALLO: el expediente no quedó asegurado'; end if;
end $$;
rollback;
