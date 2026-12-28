-- EM21: el bucket alquiler permite actualizar, con la misma condición que subir (no más amplia).
do $$
declare ins text; upd_q text; upd_c text;
begin
  select with_check into ins from pg_policies where schemaname='storage' and policyname='alquiler: subir';
  select qual, with_check into upd_q, upd_c from pg_policies where schemaname='storage' and policyname='alquiler: actualizar' and cmd='UPDATE';
  if upd_q is distinct from ins or upd_c is distinct from ins then raise exception 'EM21: la política UPDATE falta o no coincide con la de subir'; end if;
  raise notice 'EM21 OK';
end $$;
