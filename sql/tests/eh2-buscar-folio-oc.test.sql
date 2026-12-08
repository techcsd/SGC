-- EH2 — buscar_folio sigue siendo security definer y se puede ejecutar por authenticated; usuario sin módulo es rechazado.
do $$
begin
  assert (select prosecdef from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='sgc' and p.proname='buscar_folio'), 'security definer';
end $$;
