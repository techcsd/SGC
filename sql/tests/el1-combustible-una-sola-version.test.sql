-- EL3.1: registrar_combustible_app tiene UNA sola versión y la llamada de la web (con p_km_forzar) y la de la app
-- (sin p_km_forzar) resuelven sin ambigüedad. Solo lectura (to_regprocedure / pg_proc). Falla con RAISE EXCEPTION.
do $$
declare v_n int; v_web regprocedure; v_app regprocedure;
begin
  select count(*) into v_n from pg_proc p join pg_namespace n on n.oid = p.pronamespace
   where n.nspname = 'sgc' and p.proname = 'registrar_combustible_app';
  if v_n <> 1 then raise exception 'FALLO: registrar_combustible_app tiene % versiones (debe ser 1)', v_n; end if;

  -- web: nombra p_km_forzar y p_km_motivo; app: no los nombra. Ambas deben poder resolver contra la única versión.
  if not exists (select 1 from pg_proc p join pg_namespace n on n.oid = p.pronamespace
                  where n.nspname = 'sgc' and p.proname = 'registrar_combustible_app'
                    and p.proargnames @> array['p_km_forzar','p_km_motivo','p_captura','p_diferencias']::text[]
                ) then
    raise exception 'FALLO: faltan parámetros p_km_forzar/p_km_motivo/p_captura/p_diferencias';
  end if;
end $$;
