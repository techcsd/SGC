-- EL3.1 (hotfix 1.247.4) — registrar_combustible_app vuelve a UNA sola versión (26 argumentos).
-- Causa: sql/2026-11-03-dh2-combustible-km-mismo-dia.sql se aplicó en prod el 11-nov, DESPUÉS de
-- sql/2026-11-03-di4b-fix-overload-registrar-combustible.sql (4-nov), y resucitó la versión de 24
-- argumentos. La web llama con p_km_forzar/p_km_motivo (existen en ambas) => "Could not choose the
-- best candidate function". La de 26 (viva) ya trae p_km_forzar, p_captura y p_diferencias.
-- Aditiva en el sentido de que no toca la de 26: solo borra toda firma que no sea la de 26.
do $$
declare r record;
begin
  for r in
    select p.oid::regprocedure as firma
      from pg_proc p join pg_namespace n on n.oid = p.pronamespace
     where n.nspname = 'sgc' and p.proname = 'registrar_combustible_app' and p.pronargs <> 26
  loop
    execute 'drop function ' || r.firma;
  end loop;

  if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace
       where n.nspname = 'sgc' and p.proname = 'registrar_combustible_app') <> 1 then
    raise exception 'registrar_combustible_app debe quedar con UNA sola versión';
  end if;
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'sgc' and p.proname = 'registrar_combustible_app' and p.pronargs = 26
                    and has_function_privilege('authenticated', p.oid, 'EXECUTE')) then
    raise exception 'la versión de 26 argumentos no existe o authenticated no puede ejecutarla';
  end if;
end $$;
