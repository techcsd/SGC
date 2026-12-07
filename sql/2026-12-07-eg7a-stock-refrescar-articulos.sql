-- EG7 — refresco puntual de stock_por_bodega desde Odoo (lo llama la edge odoo-stock-refrescar con service_role) para que el
-- validador de existencias (aprobar requisición, conduces, app) vea la cantidad REAL de Odoo en vez de una copia de hasta 5 min.
-- Solo toca los artículos pedidos (a diferencia de odoo_stock_proyectar, que reemplaza el almacén entero). Odoo manda: negativos → 0.
-- Aditiva. Reversa: sql/_reversa/2026-12-07-eg7a-stock-refrescar-articulos.sql.
create or replace function sgc.odoo_stock_refrescar_articulos(p_bodega uuid, p_productos bigint[], p_filas jsonb)
returns integer
language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $function$
declare v_n integer;
begin
  if auth.role() <> 'service_role' then raise exception 'Solo service_role' using errcode = '42501'; end if;
  if coalesce(array_length(p_productos, 1), 0) = 0 then return 0; end if;
  perform set_config('sgc.odoo_proyectando', 'true', true);
  with f as (select (x ->> 'odoo_product_id')::bigint as pid, greatest((x ->> 'cantidad')::numeric, 0) as cant from jsonb_array_elements(coalesce(p_filas, '[]'::jsonb)) x),
  pedidos as (select a.id as articulo_id, a.odoo_product_id as pid from sgc.articulos a where a.odoo_product_id = any (p_productos)),
  m as (select p.articulo_id, coalesce(f.cant, 0) as cant from pedidos p left join f on f.pid = p.pid)
  insert into sgc.stock_por_bodega (articulo_id, bodega_id, cantidad, updated_at)
  select m.articulo_id, p_bodega, m.cant, now() from m
  on conflict (articulo_id, bodega_id) do update set cantidad = excluded.cantidad, updated_at = now();
  get diagnostics v_n = row_count;
  perform set_config('sgc.odoo_proyectando', 'false', true);
  return v_n;
end $function$;
revoke all on function sgc.odoo_stock_refrescar_articulos(uuid, bigint[], jsonb) from public, anon, authenticated;
grant execute on function sgc.odoo_stock_refrescar_articulos(uuid, bigint[], jsonb) to service_role;
