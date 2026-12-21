-- EL2: crear_reporte_app tiene UNA versión; la llamada vieja de la app (5 parámetros) sigue funcionando; con audio propio crea
-- un reporte de voz pendiente; con audio de la carpeta de otra persona falla. Transacción + rollback. Falla con RAISE EXCEPTION 'FALLO: ...'.
begin;
do $$
declare
  v_u uuid; v_otro uuid; v_id uuid := gen_random_uuid(); v_id2 uuid := gen_random_uuid(); v_origen text; v_estado text;
begin
  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'sgc' and p.proname = 'crear_reporte_app') <> 1 then
    raise exception 'FALLO: crear_reporte_app debe tener una sola versión';
  end if;

  select id into v_u from sgc.usuarios limit 1;
  select id into v_otro from sgc.usuarios where id <> v_u limit 1;
  perform set_config('request.jwt.claims', json_build_object('sub', v_u, 'role', 'authenticated')::text, true);
  set local role authenticated;

  -- 1) llamada vieja de la app (5 parámetros nombrados)
  perform sgc.crear_reporte_app(p_id => v_id, p_tipo => 'error', p_asunto => 'Prueba EL2', p_descripcion => 'texto', p_fotos => '[]'::jsonb);
  select origen into v_origen from sgc.reportes_usuario where id = v_id;
  if v_origen <> 'texto' then raise exception 'FALLO: origen esperado texto, fue %', v_origen; end if;

  -- 2) con audio propio: voz + pendiente
  perform sgc.crear_reporte_app(p_id => v_id2, p_tipo => 'bug', p_asunto => null, p_descripcion => null,
    p_audio_path => v_u::text || '/' || v_id2::text || '/voz-x.webm', p_audio_duracion => 42);
  select origen, voz_estado into v_origen, v_estado from sgc.reportes_usuario where id = v_id2;
  if v_origen <> 'voz' or v_estado <> 'pendiente' then raise exception 'FALLO: esperaba voz/pendiente, fue %/%', v_origen, v_estado; end if;

  -- 3) audio en la carpeta de otra persona: rechazado
  begin
    perform sgc.crear_reporte_app(p_id => gen_random_uuid(), p_tipo => 'bug', p_asunto => 'x', p_descripcion => 'x',
      p_audio_path => v_otro::text || '/a/voz.webm');
    raise exception 'FALLO: aceptó audio de la carpeta de otra persona';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
