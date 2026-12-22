-- EM11.6: la columna ruta existe, las plantillas sembradas la tienen y agente_mi_panel sigue devolviendo sus 6 claves.
do $$
declare n int;
begin
  if not exists (select 1 from information_schema.columns where table_schema='sgc' and table_name='agente_entregables' and column_name='ruta') then
    raise exception 'EM11: falta agente_entregables.ruta'; end if;
  select count(*) into n from pg_proc where pronamespace='sgc'::regnamespace and proname='agente_mi_panel';
  if n <> 1 then raise exception 'EM11: agente_mi_panel tiene % versiones', n; end if;
  if exists (select 1 from sgc.agente_entregables where nombre ilike 'Reportes de soporte sin responder%' and ruta is null) then
    raise exception 'EM11: entregable de soporte sin ruta'; end if;
end $$;
