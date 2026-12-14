-- Pruebas EI3c (DEV). Termina en excepción 'RESULT: ...' (rollback).
do $$
declare
  admin_id uuid := '04a1547b-8e10-447d-89be-6248019c254b';
  P1 uuid := '0977d134-cd14-4940-bc00-7bd3f88d74fe';
  r jsonb; res jsonb := '{}'::jsonb; v_prueba boolean;
begin
  select coalesce(es_prueba,false) into v_prueba from sgc.proyectos where id = P1;
  insert into sgc.personal_obra_vetos (doc_normalizado, doc_tipo, nombre, apellido, documento_numero, categoria, motivo, es_prueba, tel_normalizado)
  values (sgc.doc_normalizado('cedula', '402-9999994-4'), 'cedula', 'Veto', 'Telefonico', '402-9999994-4', 'otro', 'motivo de prueba EI3c suficiente', v_prueba, sgc._veto_tel_norm('(809) 555-0177'));
  perform set_config('request.jwt.claim.sub', admin_id::text, true); set local role authenticated;
  r := sgc.importar_personal_obra(P1, '[{"nombre":"Prueba Importada","tipo_documento":"cedula","documento_numero":"402-9999995-5","telefono":"829-111-2233"}]'::jsonb, gen_random_uuid(), 'saltar');
  reset role;
  res := res || jsonb_build_object('telefono_guardado', (select telefono from sgc.personal_obra where documento_numero = '402-9999995-5' limit 1));
  perform set_config('request.jwt.claim.sub', admin_id::text, true); set local role authenticated;
  r := sgc.importar_personal_obra(P1, '[{"nombre":"Otra Persona","tipo_documento":"cedula","documento_numero":"402-9999996-6","telefono":"(809) 555-0177"}]'::jsonb, gen_random_uuid(), 'saltar');
  reset role;
  res := res || jsonb_build_object('resultado_veto_por_telefono', r, 'creada_pese_a_veto', exists (select 1 from sgc.personal_obra where documento_numero = '402-9999996-6'));
  raise exception 'RESULT: %', res;
end $$;
