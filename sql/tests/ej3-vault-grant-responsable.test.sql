-- Prueba EJ3: (1) toda columna de boveda_entradas que usa el cliente tiene grant; (2) las RPC del registro exigen is_admin().
-- Corre en DEV dentro de transacción (rollback). Falla con RAISE EXCEPTION 'FALLO: ...'.
begin;
do $$
declare c text; v_n int;
begin
  foreach c in array array['id','tipo','nombre','sitio_url','usuario_texto','responsable_id','archivo_path','archivo_nombre','archivo_mime','etiquetas','rotar_cada_dias','ultima_rotacion','notas','creado_por','created_at','updated_at'] loop
    if not has_column_privilege('authenticated','sgc.boveda_entradas',c,'SELECT') then raise exception 'FALLO: authenticated sin grant SELECT en boveda_entradas.%', c; end if;
  end loop;
  -- las columnas secretas NO deben ser legibles
  foreach c in array array['valor_cifrado'] loop
    if exists (select 1 from information_schema.columns where table_schema='sgc' and table_name='boveda_entradas' and column_name=c)
       and has_column_privilege('authenticated','sgc.boveda_entradas',c,'SELECT') then raise exception 'FALLO: la columna secreta % es legible por authenticated', c; end if;
  end loop;
  -- no-admin: las RPC niegan
  perform set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-000000000000","role":"authenticated"}', true);
  set local role authenticated;
  begin
    perform * from sgc.boveda_accesos_contadores();
    raise exception 'FALLO: contadores respondió a un no-admin';
  exception when insufficient_privilege then null; end;
  reset role;
end $$;
rollback;
