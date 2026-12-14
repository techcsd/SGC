-- Pruebas EI3 pase de lista (DEV, fichas es_prueba). Todo en una transacción que termina en excepción 'RESULT: ...' (rollback).
do $$
declare
  admin_id uuid := '04a1547b-8e10-447d-89be-6248019c254b';
  P1 uuid := '0977d134-cd14-4940-bc00-7bd3f88d74fe';
  P2 uuid := '2d91cde9-0f70-4f48-84ed-d21d62d697d1';
  pa uuid; pb uuid; r jsonb; res jsonb := '{}'::jsonb;
begin
  insert into sgc.personal_obra (proyecto_id, nombre, apellido, tipo_documento, documento_numero, carnet_numero, es_prueba)
    values (P1, 'Prueba', 'Carnet', 'cedula', '402-9999991-1', 'CSD-TEST01', true) returning id into pa;
  insert into sgc.personal_obra (proyecto_id, nombre, apellido, tipo_documento, documento_numero, carnet_numero, es_prueba)
    values (P2, 'Prueba', 'OtraObra', 'cedula', '402-9999992-2', 'CSD-TEST02', true) returning id into pb;

  -- registrar marca presente solo (trigger db9): se limpia para probar el pase de lista desde cero
  delete from sgc.personal_obra_levantamiento_lineas where personal_id in (pa, pb);
  perform set_config('request.jwt.claim.sub', admin_id::text, true); set local role authenticated;
  -- misma obra (acepta URL y número suelto)
  r := sgc.personal_obra_verificar_carnet('https://dev.sgcconstructorasd.com/verificar/CSD-TEST01', P1); res := res || jsonb_build_object('url_misma_obra', r->>'resultado');
  r := sgc.personal_obra_verificar_carnet('csd-test01', P1); res := res || jsonb_build_object('suelto_misma_obra', r->>'resultado');
  -- otra obra
  r := sgc.personal_obra_verificar_carnet('CSD-TEST02', P1); res := res || jsonb_build_object('otra_obra', r->>'resultado');
  -- no existe / basura
  r := sgc.personal_obra_verificar_carnet('CSD-NOEXISTE', P1); res := res || jsonb_build_object('no_existe', r->>'resultado');
  r := sgc.personal_obra_verificar_carnet('   ', P1); res := res || jsonb_build_object('basura', r->>'resultado');
  -- marcar, idempotente, y ya_marcado
  r := sgc.personal_obra_pase_lista_marcar(pa, P1); res := res || jsonb_build_object('marcar1', r);
  r := sgc.personal_obra_pase_lista_marcar(pa, P1); res := res || jsonb_build_object('marcar2_idempotente', r->>'ya_marcado');
  r := sgc.personal_obra_verificar_carnet('CSD-TEST01', P1); res := res || jsonb_build_object('ya_marcado', r->>'resultado');
  -- origen guardado
  res := res || jsonb_build_object('origen_carnet', (select count(*) from sgc.personal_obra_levantamiento_lineas where personal_id = pa and origen = 'carnet'));
  -- no se marca a alguien de otra obra
  begin perform sgc.personal_obra_pase_lista_marcar(pb, P1); res := res || '{"marcar_otra_obra":"NO BLOQUEADO"}'; exception when others then res := res || jsonb_build_object('marcar_otra_obra', sqlstate); end;
  -- no coincide deja evento
  perform sgc.personal_obra_pase_lista_no_coincide(pa, P1, 'cara distinta');
  res := res || jsonb_build_object('evento_no_coincide', (select count(*) from sgc.personal_obra_pase_lista_eventos where personal_id = pa));
  -- vetado
  reset role;
  insert into sgc.personal_obra_vetos (doc_normalizado, doc_tipo, nombre, personal_obra_id, categoria, motivo, es_prueba)
    values (sgc.doc_normalizado('cedula', '402-9999991-1'), 'cedula', 'Prueba', pa, 'otro', 'Motivo suficientemente largo de prueba', true);
  perform set_config('request.jwt.claim.sub', admin_id::text, true); set local role authenticated;
  r := sgc.personal_obra_verificar_carnet('CSD-TEST01', P1); res := res || jsonb_build_object('vetado', r->>'resultado');
  begin perform sgc.personal_obra_pase_lista_marcar(pa, P1); exception when others then res := res || jsonb_build_object('marcar_vetado', sqlerrm); end;
  -- usuario sin acceso a la obra
  reset role;
  perform set_config('request.jwt.claim.sub', gen_random_uuid()::text, true); set local role authenticated;
  begin perform sgc.personal_obra_verificar_carnet('CSD-TEST01', P1); res := res || '{"sin_acceso":"VIO DATOS"}'; exception when others then res := res || jsonb_build_object('sin_acceso', sqlstate); end;
  begin perform sgc.personal_obra_pase_lista_marcar(pa, P1); res := res || '{"sin_acceso_marcar":"MARCO"}'; exception when others then res := res || jsonb_build_object('sin_acceso_marcar', sqlstate); end;
  reset role;
  raise exception 'RESULT: %', res::text;
end $$;
