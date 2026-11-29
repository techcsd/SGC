-- Reversa de 2026-11-28-eb-f3-ubicacion-rpcs-app.sql (NO se ejecuta sola). Vuelve a las firmas con p_firma_path sin parametro de ubicacion.
-- Hacerlo SOLO si la app aun no manda ubicacion. Se regenera quitando el parametro y la columna de la definicion viva.
begin;
do $rev$
declare v_old oid; v_def text; v_new text;
begin
  select p.oid into v_old from pg_proc p where p.pronamespace='sgc'::regnamespace and p.proname='registrar_salida_app' and pg_get_function_identity_arguments(p.oid) like '%p_ubicacion_origen_id%';
  if v_old is not null then
    v_def := pg_get_functiondef(v_old);
    v_def := replace(v_def, ', p_ubicacion_origen_id uuid DEFAULT NULL::uuid)', ')');
    v_def := replace(v_def, 'foto_path, firma_path, ubicacion_origen_id)', 'foto_path, firma_path)');
    v_def := replace(v_def, ', p_ubicacion_origen_id);', ');');
    execute format('drop function %s', v_old::regprocedure); execute v_def;
  end if;
  select p.oid into v_old from pg_proc p where p.pronamespace='sgc'::regnamespace and p.proname='registrar_entrada_app' and pg_get_function_identity_arguments(p.oid) like '%p_ubicacion_destino_id%';
  if v_old is not null then
    v_def := pg_get_functiondef(v_old);
    v_def := replace(v_def, ', p_ubicacion_destino_id uuid DEFAULT NULL::uuid)', ')');
    v_def := replace(v_def, 'foto_path, firma_path, ubicacion_destino_id)', 'foto_path, firma_path)');
    v_def := replace(v_def, ', p_ubicacion_destino_id);', ');');
    execute format('drop function %s', v_old::regprocedure); execute v_def;
  end if;
end $rev$;
revoke all on function sgc.registrar_salida_app(uuid,uuid,uuid,text,jsonb,text,timestamptz,text) from public, anon;
grant execute on function sgc.registrar_salida_app(uuid,uuid,uuid,text,jsonb,text,timestamptz,text) to authenticated, service_role;
revoke all on function sgc.registrar_entrada_app(uuid,uuid,text,jsonb,text,timestamptz,text) from public, anon;
grant execute on function sgc.registrar_entrada_app(uuid,uuid,text,jsonb,text,timestamptz,text) to authenticated, service_role;
commit;
