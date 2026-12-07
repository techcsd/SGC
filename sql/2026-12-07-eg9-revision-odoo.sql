-- EG7 — «Revisar en Odoo» (admin/Tecnología): artículos duplicados (mismo nombre normalizado o «(copia)») con su existencia,
-- para que Chai los depure en Odoo. Solo lectura. Aditiva. Reversa: sql/_reversa/2026-12-07-eg9-revision-odoo.sql.
create or replace function sgc.inventario_duplicados_odoo()
returns jsonb language plpgsql stable security definer set search_path to 'sgc', 'pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return coalesce((
    with base as (
      select a.id, a.codigo, a.nombre, a.odoo_product_id,
             btrim(regexp_replace(lower(extensions.unaccent(regexp_replace(a.nombre, '\(\s*copia[^)]*\)', ' ', 'gi'))), '\s+', ' ', 'g')) as norm,
             a.nombre ~* '\(\s*copia' as es_copia,
             coalesce((select sum(s.cantidad) from sgc.stock_por_bodega s where s.articulo_id = a.id), 0) as stock
        from sgc.articulos a where a.activo and not coalesce(a.es_prueba, false) and a.odoo_product_id is not null
    ), grupos as (
      select norm, count(*) n, bool_or(es_copia) hay_copia from base group by norm having count(*) > 1 or bool_or(es_copia)
    )
    select jsonb_agg(jsonb_build_object(
        'nombre', g.norm, 'cantidad', g.n,
        'articulos', (select jsonb_agg(jsonb_build_object('codigo', b.codigo, 'nombre', b.nombre, 'odoo_product_id', b.odoo_product_id, 'stock_total', b.stock, 'es_copia', b.es_copia) order by b.es_copia, b.nombre)
                        from base b where b.norm = g.norm)
      ) order by g.n desc, g.norm)
    from grupos g
  ), '[]'::jsonb);
end $$;
revoke all on function sgc.inventario_duplicados_odoo() from public, anon;
grant execute on function sgc.inventario_duplicados_odoo() to authenticated;
