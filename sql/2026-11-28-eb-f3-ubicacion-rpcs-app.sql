-- 2026-11-28 -- PROMPT-158 F3 (EB-09): la app (csd-app) puede mandar la ubicacion de origen/destino.
-- registrar_salida_app gana p_ubicacion_origen_id y registrar_entrada_app gana p_ubicacion_destino_id (ambos DEFAULT NULL = igual que hoy).
-- Se parte de la definicion VIVA de la sobrecarga con p_firma_path (la que usa la app) y solo se agrega el parametro y la columna;
-- la validacion (misma bodega + activa) la hacen los triggers de salidas_inventario / entradas_inventario (no se confia en el cliente).
-- La sobrecarga vieja (sin firma) no se toca. Se reemplaza la de firma por una firma superconjunto: las llamadas existentes siguen igual.
-- Reversa: sql/_reversa/2026-11-28-eb-f3-ubicacion-rpcs-app.reversa.sql
begin;
set local lock_timeout = '3s';

do $mig$
declare
  v_old oid; v_def text; v_new text;
begin
  -- SALIDA
  select p.oid into v_old from pg_proc p where p.pronamespace = 'sgc'::regnamespace and p.proname = 'registrar_salida_app'
    and pg_get_function_identity_arguments(p.oid) like '%p_firma_path text' and pg_get_function_identity_arguments(p.oid) not like '%p_ubicacion_origen_id%';
  if v_old is not null then
    v_def := pg_get_functiondef(v_old);
    v_new := replace(v_def, 'p_firma_path text DEFAULT NULL::text)', 'p_firma_path text DEFAULT NULL::text, p_ubicacion_origen_id uuid DEFAULT NULL::uuid)');
    if v_new = v_def then raise exception 'salida: firma no encontrada'; end if;
    v_def := v_new;
    v_new := replace(v_def, 'foto_path, firma_path)', 'foto_path, firma_path, ubicacion_origen_id)');
    if v_new = v_def then raise exception 'salida: columnas no encontradas'; end if;
    v_def := v_new;
    v_new := replace(v_def, 'auth.uid(), p_foto_path, nullif(p_firma_path, ''''));', 'auth.uid(), p_foto_path, nullif(p_firma_path, ''''), p_ubicacion_origen_id);');
    if v_new = v_def then raise exception 'salida: values no encontrado'; end if;
    execute format('drop function %s', v_old::regprocedure);
    execute v_new;
  end if;

  -- ENTRADA
  select p.oid into v_old from pg_proc p where p.pronamespace = 'sgc'::regnamespace and p.proname = 'registrar_entrada_app'
    and pg_get_function_identity_arguments(p.oid) like '%p_firma_path text' and pg_get_function_identity_arguments(p.oid) not like '%p_ubicacion_destino_id%';
  if v_old is not null then
    v_def := pg_get_functiondef(v_old);
    v_new := replace(v_def, 'p_firma_path text DEFAULT NULL::text)', 'p_firma_path text DEFAULT NULL::text, p_ubicacion_destino_id uuid DEFAULT NULL::uuid)');
    if v_new = v_def then raise exception 'entrada: firma no encontrada'; end if;
    v_def := v_new;
    v_new := replace(v_def, 'foto_path, firma_path)', 'foto_path, firma_path, ubicacion_destino_id)');
    if v_new = v_def then raise exception 'entrada: columnas no encontradas'; end if;
    v_def := v_new;
    v_new := replace(v_def, 'p_foto_path, nullif(p_firma_path, ''''));', 'p_foto_path, nullif(p_firma_path, ''''), p_ubicacion_destino_id);');
    if v_new = v_def then raise exception 'entrada: values no encontrado'; end if;
    execute format('drop function %s', v_old::regprocedure);
    execute v_new;
  end if;
end
$mig$;

-- DROP+CREATE pierde los permisos: mismos que las demas RPCs de la app.
revoke all on function sgc.registrar_salida_app(uuid,uuid,uuid,text,jsonb,text,timestamptz,text,uuid) from public, anon;
grant execute on function sgc.registrar_salida_app(uuid,uuid,uuid,text,jsonb,text,timestamptz,text,uuid) to authenticated, service_role;
revoke all on function sgc.registrar_entrada_app(uuid,uuid,text,jsonb,text,timestamptz,text,uuid) from public, anon;
grant execute on function sgc.registrar_entrada_app(uuid,uuid,text,jsonb,text,timestamptz,text,uuid) to authenticated, service_role;

commit;
