-- Pruebas EI3b (DEV, ficha es_prueba). Termina en excepción 'RESULT: ...' (rollback).
do $$
declare
  admin_id uuid := '04a1547b-8e10-447d-89be-6248019c254b';
  P1 uuid := '0977d134-cd14-4940-bc00-7bd3f88d74fe';
  u1 uuid; u2 uuid; pa uuid; res jsonb := '{}'::jsonb;
begin
  select id into u1 from sgc.usuarios where id <> admin_id order by id limit 1;
  select id into u2 from sgc.usuarios where id <> admin_id and id <> u1 order by id limit 1;
  insert into sgc.personal_obra (proyecto_id, nombre, apellido, tipo_documento, documento_numero, carnet_numero, es_prueba, registrado_por)
    values (P1, 'Prueba', 'Alerta', 'cedula', '402-9999993-3', 'CSD-TEST03', true, u1) returning id into pa;
  update sgc.proyectos set responsable_id = u2 where id = P1;
  delete from sgc.notificaciones where ruta = '/proyectos/personal/' || pa;
  perform set_config('request.jwt.claim.sub', admin_id::text, true); set local role authenticated;
  perform sgc.personal_obra_pase_lista_no_coincide(pa, P1, 'cara distinta');
  reset role;
  res := res || jsonb_build_object(
    'avisa_registrador', exists (select 1 from sgc.notificaciones where ruta = '/proyectos/personal/' || pa and usuario_id = u1),
    'avisa_responsable', exists (select 1 from sgc.notificaciones where ruta = '/proyectos/personal/' || pa and usuario_id = u2),
    'no_avisa_al_actor', not exists (select 1 from sgc.notificaciones where ruta = '/proyectos/personal/' || pa and usuario_id = admin_id),
    'sin_duplicados', (select count(*) = count(distinct usuario_id) from sgc.notificaciones where ruta = '/proyectos/personal/' || pa));
  raise exception 'RESULT: %', res;
end $$;
