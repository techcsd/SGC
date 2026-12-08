create or replace function sgc.ubicaciones_almacen(p_incluir_prueba boolean default false)
returns table(id uuid, nombre text, es_central boolean, proyecto_id uuid, proyecto_nombre text)
language sql stable security definer set search_path to 'sgc', 'pg_temp'
as $function$
  select b.id, b.nombre, (b.proyecto_id is null) as es_central, b.proyecto_id, p.nombre as proyecto_nombre
    from sgc.bodegas b left join sgc.proyectos p on p.id = b.proyecto_id
   where b.activo and (p_incluir_prueba or coalesce(b.es_prueba, false) = false)
   order by (b.proyecto_id is null) desc, b.nombre;
$function$;
