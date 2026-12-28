-- EM19: la columna de intentos existe, arranca en 0 y authenticated puede leer la fila completa.
do $$
begin
  if not exists (select 1 from information_schema.columns where table_schema='sgc' and table_name='reportes_usuario'
                  and column_name='voz_intentos' and column_default='0' and is_nullable='NO') then
    raise exception 'EM19: falta voz_intentos';
  end if;
  if not has_column_privilege('authenticated', 'sgc.reportes_usuario', 'voz_intentos', 'select') then
    raise exception 'EM19: authenticated no puede leer voz_intentos';
  end if;
  raise notice 'EM19 OK';
end $$;
