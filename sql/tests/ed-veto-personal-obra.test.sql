-- Pruebas ED veto (DEV, fichas es_prueba). Todo corre en una transacción que termina en excepción 'RESULT: ...' (rollback).
do $$
declare
  admin_id uuid := '04a1547b-8e10-447d-89be-6248019c254b';
  capataz_id uuid := '902cd777-26a5-49ff-8253-b6e8d547637a';
  P1 uuid := '0977d134-cd14-4940-bc00-7bd3f88d74fe';
  P2 uuid := '2d91cde9-0f70-4f48-84ed-d21d62d697d1';
  pa uuid; r jsonb; res jsonb := '{}'::jsonb; msg text; vid uuid; n int;
begin
  insert into sgc.personal_obra (proyecto_id, nombre, apellido, tipo_documento, documento_numero) values (P1,'Prueba','Vetable','cedula','001-1234567-8') returning id into pa;
  perform set_config('request.jwt.claim.sub', capataz_id::text, true); set local role authenticated;
  begin perform sgc.personal_obra_vetar(pa,'cedula',null,null,null,'otro','Motivo suficientemente largo de prueba'); res := res || '{"capataz_puede_vetar":true}'; exception when others then res := res || jsonb_build_object('capataz_vetar', sqlstate); end;
  reset role;
  perform set_config('request.jwt.claim.sub', admin_id::text, true); set local role authenticated;
  begin perform sgc.personal_obra_vetar(pa,'cedula',null,null,null,'otro','corto'); exception when others then res := res || jsonb_build_object('motivo_corto', sqlstate); end;
  r := sgc.personal_obra_vetar(pa,'cedula',null,null,null,'robo_hurto','Hechos concretos de la prueba: sustraccion de material');
  vid := (r->>'veto_id')::uuid; res := res || jsonb_build_object('vetar_ok', vid is not null);
  begin perform sgc.personal_obra_vetar(pa,'cedula',null,null,null,'otro','Otro intento con motivo largo'); exception when others then res := res || jsonb_build_object('duplicado', sqlerrm); end;
  reset role;
  -- mismo documento, otra obra, sin guiones -> bloqueado
  begin insert into sgc.personal_obra (proyecto_id, nombre, tipo_documento, documento_numero) values (P2,'Otro','cedula','00112345678'); res := res || '{"otra_obra":"NO BLOQUEADO"}'; exception when others then res := res || jsonb_build_object('otra_obra', sqlerrm); end;
  -- reactivacion del ya registrado
  update sgc.personal_obra set estado='inactivo', activo_en_obra=false where id=pa;
  begin update sgc.personal_obra set estado='activo', activo_en_obra=true where id=pa; res := res || '{"reactivar":"NO BLOQUEADO"}'; exception when others then res := res || jsonb_build_object('reactivar', sqlerrm); end;
  -- importacion mixta
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  r := sgc.importar_personal_obra(P2, '[{"nombre":"V","documento_numero":"001.1234567.8"},{"nombre":"Ok1","documento_numero":"40200000001"},{"nombre":"Ok2","documento_numero":"40200000002"}]'::jsonb, gen_random_uuid(), 'actualizar');
  res := res || jsonb_build_object('import', r - 'errores', 'import_err0', r->'errores'->0->>'codigo');
  r := sgc.importar_listado_personal_obra(P2, '[{"nombre":"V","documento_numero":"00112345678"},{"nombre":"Ok3","documento_numero":"40200000003"}]'::jsonb, gen_random_uuid());
  res := res || jsonb_build_object('listado', r - 'errores');
  -- levantamiento presente
  begin perform sgc.levantamiento_marcar(pa, true); res := res || '{"levantamiento":"NO BLOQUEADO"}'; exception when others then res := res || jsonb_build_object('levantamiento', sqlerrm); end;
  -- consultar
  r := sgc.personal_obra_veto_consultar('cedula','001-1234567-8',null,null); res := res || jsonb_build_object('consultar_vetado', r->'vetado', 'tiene_motivo', r->'veto'->>'motivo' is not null);
  r := sgc.personal_obra_veto_consultar('cedula',null,'Prueba','Vetable'); res := res || jsonb_build_object('sin_doc_posible', jsonb_array_length(r->'posible_coincidencia'), 'sin_doc_vetado', r->'vetado', 'sin_doc_motivo', r->'posible_coincidencia'->0 ? 'motivo');
  r := sgc.personal_obra_vetados_en_obra(null); res := res || jsonb_build_object('vetados_en_obra', jsonb_array_length(r));
  -- candidato sin bloqueo
  select count(*) into n from sgc.personal_obra_veto_eventos where veto_id = vid; res := res || jsonb_build_object('eventos', n);
  select count(*) into n from sgc.personal_obra_veto_eventos where veto_id = vid and tipo='intento_bloqueado'; res := res || jsonb_build_object('intentos', n);
  select count(*) into n from sgc.auditoria where tabla in ('personal_obra_vetos','personal_obra_veto_eventos') and registro_id in (vid::text) ; res := res || jsonb_build_object('auditoria_veto', n);
  -- append-only
  begin delete from sgc.personal_obra_veto_eventos where veto_id = vid; res := res || '{"append_only":"NO"}'; exception when others then res := res || jsonb_build_object('append_only', sqlstate); end;
  -- RLS: usuario sin acceso (almacenista)
  -- levantar -> vuelve a poder registrarse
  perform set_config('request.jwt.claim.sub', admin_id::text, true); set local role authenticated;
  begin perform sgc.personal_obra_veto_levantar(vid,'corto'); exception when others then res := res || jsonb_build_object('levantar_corto', sqlstate); end;
  perform sgc.personal_obra_veto_levantar(vid,'Se aclaro el caso, motivo de prueba suficiente');
  reset role;
  begin insert into sgc.personal_obra (proyecto_id, nombre, tipo_documento, documento_numero) values (P2,'Otro','cedula','00112345678'); res := res || '{"tras_levantar":"registrado"}'; exception when others then res := res || jsonb_build_object('tras_levantar', sqlerrm); end;
  raise exception 'RESULT: %', res::text;
end $$;
