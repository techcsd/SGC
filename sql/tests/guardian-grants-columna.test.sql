-- Guardián EJ3: en toda tabla de `sgc` donde `authenticated` NO tiene SELECT de tabla pero SÍ de algunas columnas
-- (patrón del Vault, cz4), toda columna sin grant debe estar en la lista de columnas SECRETAS a propósito.
-- Una columna nueva sin grant (como `responsable_id` en dh4) rompe el cliente con "permission denied": este test lo avisa.
-- Corre en DEV y PROD (solo lectura). Falla con RAISE EXCEPTION 'FALLO: ...'.
do $$
declare r record; v_fallos text := '';
  v_secretas constant text[] := array['boveda_entradas.valor_cifrado','boveda_entradas.valor_iv'];
begin
  for r in
    select c.relname as tabla, a.attname as columna
      from pg_class c join pg_namespace n on n.oid = c.relnamespace and n.nspname = 'sgc'
      join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
     where c.relkind = 'r'
       and not has_table_privilege('authenticated', c.oid, 'SELECT')
       and exists (select 1 from pg_attribute x where x.attrelid = c.oid and x.attnum > 0 and not x.attisdropped
                    and has_column_privilege('authenticated', c.oid, x.attnum, 'SELECT'))
       and not has_column_privilege('authenticated', c.oid, a.attnum, 'SELECT')
  loop
    if not (r.tabla || '.' || r.columna) = any (v_secretas) then v_fallos := v_fallos || ' ' || r.tabla || '.' || r.columna; end if;
  end loop;
  if v_fallos <> '' then raise exception 'FALLO: columnas sin grant SELECT para authenticated (agrega el grant o márcala secreta aquí):%', v_fallos; end if;
end $$;
