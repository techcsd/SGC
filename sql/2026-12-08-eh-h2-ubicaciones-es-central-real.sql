-- EH-H2 — `ubicaciones_almacen` calculaba es_central como «sin obra» (proyecto_id is null): los 8 almacenes traídos de Odoo
-- sin obra salían como «centrales» (10 en total). La fuente de verdad es la columna bodegas.es_central (BO1: solo Bodega Central).
-- Misma firma (create or replace). Los almacenes sin obra se siguen listando, con proyecto_nombre null («sin obra asignada»).
-- Reversa: sql/_reversa/2026-12-08-eh-h2-ubicaciones-es-central-real.sql.
create or replace function sgc.ubicaciones_almacen(p_incluir_prueba boolean default false)
returns table(id uuid, nombre text, es_central boolean, proyecto_id uuid, proyecto_nombre text)
language sql stable security definer set search_path to 'sgc', 'pg_temp'
as $function$
  select b.id,
         b.nombre,
         coalesce(b.es_central, false) as es_central,
         b.proyecto_id,
         p.nombre as proyecto_nombre
    from sgc.bodegas b
    left join sgc.proyectos p on p.id = b.proyecto_id
   where b.activo
     and (p_incluir_prueba or coalesce(b.es_prueba, false) = false)
   order by coalesce(b.es_central, false) desc, (b.proyecto_id is null) desc, b.nombre;
$function$;
