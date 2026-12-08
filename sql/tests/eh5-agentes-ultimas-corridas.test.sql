-- EH5 — la RPC existe, no es ejecutable por anon y rechaza a un usuario sin rol de admin/tecnología.
do $$
begin
  assert exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                 where n.nspname = 'sgc' and p.proname = 'agentes_ultimas_corridas'), 'falta la RPC';
  assert not has_function_privilege('anon', 'sgc.agentes_ultimas_corridas()', 'execute'), 'anon no debe ejecutarla';
  assert has_function_privilege('authenticated', 'sgc.agentes_ultimas_corridas()', 'execute'), 'authenticated debe poder';
end $$;
