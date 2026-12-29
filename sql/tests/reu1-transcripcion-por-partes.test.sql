-- REU1: la columna existe, la edge (service_role) puede escribirla y authenticated no. Hace rollback.
begin;
do $$ begin
  assert exists (select 1 from information_schema.columns where table_schema='sgc' and table_name='reunion_grabacion_partes' and column_name='texto'), 'falta la columna texto';
  assert has_column_privilege('service_role','sgc.reunion_grabacion_partes','texto','update'), 'service_role no puede escribir texto';
  assert not has_column_privilege('authenticated','sgc.reunion_grabacion_partes','texto','update'), 'authenticated no debe escribir texto';
end $$;
rollback;
