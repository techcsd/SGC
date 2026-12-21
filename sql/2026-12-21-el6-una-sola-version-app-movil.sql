-- EL6 (EL-H2, parte app móvil) — 5 funciones que la APP MÓVIL llama tenían dos versiones donde cualquier llamada con el juego de
-- parámetros común a ambas era AMBIGUA para PostgREST («Could not choose the best candidate function»), igual que pasó con
-- registrar_combustible_app. En las 5 la versión grande ya trae DEFAULT en los parámetros extra y es un superconjunto de la chica:
-- se borra la chica y las llamadas con el juego viejo resuelven a la grande.
--   chofer_registrar_compra_ferreteria (10 → 11), chofer_registrar_devolucion (12 → 13), crear_bitacora_app (36 → 41),
--   registrar_entrada_app (6 → 8), registrar_salida_app (7 → 9).
-- NO se tocan crear_conduce_simple (14/15) ni notificar_modulo (5/7): son sobrecargas INTENCIONALES y sin ambigüedad (la grande
-- no tiene defaults, así que cada llamada solo encaja con una; crear_conduce_simple de 15 argumentos llama a la de 14).
--   node scripts/apply-migration.mjs sql/2026-12-21-el6-una-sola-version-app-movil.sql --env dev
begin;
set local search_path = sgc, public;

do $$
declare r record; v_oid oid;
begin
  for r in select * from (values
      ('chofer_registrar_compra_ferreteria', 10, 11), ('chofer_registrar_devolucion', 12, 13), ('crear_bitacora_app', 36, 41),
      ('registrar_entrada_app', 6, 8), ('registrar_salida_app', 7, 9)
    ) t(nombre, chica, grande)
  loop
    -- la grande debe existir, tener defaults y NO exigir más parámetros que los que la chica ya recibía
    if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                    where n.nspname = 'sgc' and p.proname = r.nombre and p.pronargs = r.grande
                      and p.pronargs - p.pronargdefaults <= r.chica) then
      raise exception 'sgc.% (% args) no existe o exige más parámetros que la versión de %', r.nombre, r.grande, r.chica;
    end if;
    for v_oid in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'sgc' and p.proname = r.nombre and p.pronargs = r.chica
    loop
      execute 'drop function ' || v_oid::regprocedure;
    end loop;
    if (select count(*) from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'sgc' and p.proname = r.nombre) <> 1 then
      raise exception 'sgc.% debe quedar con UNA sola versión', r.nombre;
    end if;
  end loop;
end $$;

commit;
