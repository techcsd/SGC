-- EO4/6/7/8/11 — objetos, permisos y comportamiento del trigger de fotos. Hace rollback.
begin;
do $$
declare v_r uuid; v_u uuid; v_n uuid; v_t uuid;
begin
  assert has_table_privilege('authenticated','sgc.reunion_nota_fotos','select'), 'authenticated no lee fotos';
  assert not has_table_privilege('authenticated','sgc.reunion_nota_fotos','insert'), 'las fotos solo entran por RPC';
  assert not has_table_privilege('authenticated','sgc.reunion_hablantes','insert'), 'hablantes solo por RPC';
  assert not has_function_privilege('authenticated','sgc.reunion_acta_versionar(uuid,uuid)','execute'), 'versionar es solo de la edge';
  assert has_function_privilege('service_role','sgc.reunion_acta_versionar(uuid,uuid)','execute'), 'la edge no puede versionar';
  assert not has_function_privilege('anon','sgc.reunion_nota_foto_agregar(uuid,text)','execute'), 'anon no';
  assert (select count(*) from sgc.reunion_glosario where termino = 'Claude Enterprise') = 1, 'falta la semilla';
  assert pg_get_constraintdef((select oid from pg_constraint where conname='reunion_grabaciones_origen_check')) like '%web_vivo%', 'falta web_vivo';
  assert pg_get_functiondef('sgc.reunion_detalle(uuid)'::regprocedure) like '%responsable_estado%', 'detalle sin estado';
  assert pg_get_functiondef('sgc.reunion_detalle(uuid)'::regprocedure) like '%reunion_nota_fotos%', 'detalle sin fotos';

  select id into v_u from sgc.usuarios where activo limit 1;
  select id into v_t from sgc.reunion_tipos where activo limit 1;
  insert into sgc.reuniones (tipo_id, titulo, inicio, fin, modalidad, organizador_id)
  values (v_t, 'prueba eo4', now(), now() + interval '1 hour', 'presencial', v_u) returning id into v_r;
  insert into sgc.reunion_notas (reunion_id, usuario_id, texto, foto_path) values (v_r, v_u, 'a', v_r::text || '/1.jpg') returning id into v_n;
  update sgc.reunion_notas set foto_path = v_r::text || '/2.jpg' where id = v_n;
  assert (select count(*) from sgc.reunion_nota_fotos where nota_id = v_n) = 2, 'la segunda foto pisó a la primera';
  insert into sgc.reunion_actas (reunion_id, resumen) values (v_r, 'v1');
  assert sgc.reunion_acta_versionar(v_r, v_u) = 1, 'no versionó';
  assert (select version from sgc.reunion_actas where reunion_id = v_r) = 2, 'no subió versión';
  assert (select resumen from sgc.reunion_actas_versiones where reunion_id = v_r) = 'v1', 'no guardó la anterior';
end $$;
rollback;
