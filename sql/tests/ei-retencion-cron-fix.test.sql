-- Pruebas EI retención (DEV). Termina en excepción 'RESULT: ...' (rollback).
do $$
declare
  v_snap_ref uuid; v_snap_libre uuid; v_bit uuid; r jsonb; res jsonb := '{}'::jsonb; v_n int;
begin
  -- dos snapshots viejos (uno lo usa una bitácora, otro no) → reproduce el fallo de prod
  -- se copian filas existentes (la tabla tiene columnas obligatorias) y se envejecen
  create temp table _snap_modelo on commit drop as select * from sgc.weather_snapshots limit 1;
  update _snap_modelo set id = gen_random_uuid(), capturado_en = now() - interval '400 days';
  insert into sgc.weather_snapshots select * from _snap_modelo returning id into v_snap_ref;
  update _snap_modelo set id = gen_random_uuid();
  insert into sgc.weather_snapshots select * from _snap_modelo returning id into v_snap_libre;
  select id into v_bit from sgc.bitacoras order by created_at desc limit 1;
  update sgc.bitacoras set weather_snapshot_id = v_snap_ref where id = v_bit;
  insert into sgc.parametros (clave, valor) values ('retencion_weather_snapshots_dias', '30')
    on conflict (clave) do update set valor = '30';

  r := sgc.purgar_retencion_tablas();
  res := res || jsonb_build_object('no_lanzo_excepcion', true,
    'referenciado_sobrevive', exists (select 1 from sgc.weather_snapshots where id = v_snap_ref),
    'libre_borrado', not exists (select 1 from sgc.weather_snapshots where id = v_snap_libre),
    'siguio_con_posiciones', r ? 'chofer_posiciones',
    'sin_errores', not exists (select 1 from jsonb_object_keys(r) k where k like '%\_error'));

  -- la purga de mensajes encola los adjuntos (no toca storage)
  insert into sgc.wa_grupos (jid, nombre, modo) values ('ei-test@g.us', 'EI prueba', 'memoria') on conflict do nothing;
  insert into sgc.wa_mensajes_grupo (wa_message_id, grupo_jid, autor_telefono, tipo, media_ref, enviado_en)
    values ('ei-test-1', 'ei-test@g.us', '0000000000', 'imagen', 'ei-test/viejo.jpg', now() - interval '200 days');
  v_n := sgc.wa_purgar_mensajes_viejos();
  res := res || jsonb_build_object('mensaje_viejo_borrado', not exists (select 1 from sgc.wa_mensajes_grupo where wa_message_id = 'ei-test-1'),
    'media_encolada', exists (select 1 from sgc.wa_media_por_borrar where path = 'ei-test/viejo.jpg'));
  raise exception 'RESULT: %', res;
end $$;
