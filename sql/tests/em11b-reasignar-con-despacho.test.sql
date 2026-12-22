-- EM11.7: la reasignación ya no se bloquea por tener algo despachado (solo si el renglón está completo).
do $$
declare src text;
begin
  select prosrc into src from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'reemplazar_articulo_renglon_requisicion';
  if src like '%no se puede cambiar su artículo%' then raise exception 'EM11b: sigue bloqueando por despacho parcial'; end if;
  if src not like '%despachado_conservado%' then raise exception 'EM11b: falta despachado_conservado'; end if;
  if (select count(*) from pg_proc where pronamespace = 'sgc'::regnamespace and proname = 'reemplazar_articulo_renglon_requisicion') <> 1 then
    raise exception 'EM11b: más de una versión'; end if;
end $$;
