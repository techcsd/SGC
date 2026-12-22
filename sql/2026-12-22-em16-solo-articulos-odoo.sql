-- EM16a (N16): interruptor «solo artículos de Odoo» para los selectores (requisiciones, conduces, compras, ajustes).
-- Default APAGADO: antes de encenderlo en prod hay que revisar la lista de artículos usados en 90 días sin vínculo
-- (sql/diagnosticos o la consulta de abajo). Se enciende con: update sgc.config_entorno set valor='on' where clave='solo_articulos_odoo'.
insert into sgc.config_entorno (clave, valor) values ('solo_articulos_odoo', 'off') on conflict (clave) do nothing;

create or replace function sgc.solo_articulos_odoo()
returns boolean language sql stable security definer set search_path = sgc, pg_temp as $$
  select coalesce((select valor = 'on' from sgc.config_entorno where clave = 'solo_articulos_odoo'), false)
$$;
revoke all on function sgc.solo_articulos_odoo() from public, anon;
grant execute on function sgc.solo_articulos_odoo() to authenticated, service_role;

-- Para decidir si es seguro encenderlo: artículos USADOS en los últimos 90 días sin producto de Odoo.
create or replace function sgc.articulos_usados_sin_odoo(p_dias integer default 90)
returns table(articulo_id uuid, codigo text, nombre text, usos bigint)
language sql stable security definer set search_path = sgc, pg_temp as $$
  select a.id, a.codigo::text, a.nombre::text, count(*)::bigint
    from sgc.detalle_salidas ds
    join sgc.salidas_inventario s on s.id = ds.salida_id
    join sgc.articulos a on a.id = ds.articulo_id
   where sgc.is_admin() and s.created_at > now() - make_interval(days => p_dias)
     and a.activo and a.odoo_product_id is null and not coalesce(s.es_prueba, false)
   group by a.id, a.codigo, a.nombre
   order by 4 desc
$$;
revoke all on function sgc.articulos_usados_sin_odoo(integer) from public, anon;
grant execute on function sgc.articulos_usados_sin_odoo(integer) to authenticated, service_role;
