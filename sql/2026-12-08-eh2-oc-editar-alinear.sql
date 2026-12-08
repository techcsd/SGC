-- EH2 — el conector de Claude podía crear una OC nueva pero no editar una existente («OC-202612-0010»).
-- listar_ordenes_compra (buscar), actualizar_orden_compra (editar campos permitidos) y oc_alinear_desde_odoo
-- (traer estado/totales que Odoo ya tiene). Todas security definer, módulo compras. Aditiva.
-- Reversa: sql/_reversa/2026-12-08-eh2-oc-editar-alinear.sql.
create or replace function sgc.listar_ordenes_compra(p_busqueda text default null, p_limite int default 20)
returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('compras')) then raise exception 'Requiere el módulo compras' using errcode = '42501'; end if;
  return coalesce((
    select jsonb_agg(x) from (
      select jsonb_build_object('id', o.id, 'numero', o.numero, 'estado', o.estado, 'total', o.total, 'fecha', o.fecha,
             'fecha_entrega_esperada', o.fecha_entrega_esperada, 'odoo_id', o.odoo_id, 'notas', o.notas,
             'ruta', '/compras/ordenes/' || o.id::text) x
      from sgc.ordenes_compra o
      where coalesce(o.es_prueba, false) = false
        and (p_busqueda is null or btrim(p_busqueda) = '' or o.numero ilike '%' || btrim(p_busqueda) || '%')
      order by o.fecha desc nulls last, o.numero desc
      limit least(greatest(coalesce(p_limite, 20), 1), 50)
    ) t), '[]'::jsonb);
end $$;
revoke all on function sgc.listar_ordenes_compra(text, int) from public, anon;
grant execute on function sgc.listar_ordenes_compra(text, int) to authenticated;

-- Edita solo campos «blandos». No toca proveedor/proyecto/líneas de una OC ya publicada en Odoo.
create or replace function sgc.actualizar_orden_compra(p_id uuid, p_estado text default null, p_fecha_entrega_esperada date default null,
  p_notas text default null, p_total numeric default null)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('compras')) then raise exception 'Requiere el módulo compras' using errcode = '42501'; end if;
  if not exists (select 1 from sgc.ordenes_compra where id = p_id) then raise exception 'No existe la orden de compra.' using errcode = 'P0002'; end if;
  update sgc.ordenes_compra set
    estado = coalesce(nullif(btrim(p_estado), ''), estado),
    fecha_entrega_esperada = coalesce(p_fecha_entrega_esperada, fecha_entrega_esperada),
    notas = coalesce(p_notas, notas),
    total = coalesce(p_total, total),
    updated_at = now()
  where id = p_id;
end $$;
revoke all on function sgc.actualizar_orden_compra(uuid, text, date, text, numeric) from public, anon;
grant execute on function sgc.actualizar_orden_compra(uuid, text, date, text, numeric) to authenticated;

-- Alinea SGC con lo que Odoo ya tiene (estado y total) y deja la hora de la última lectura.
create or replace function sgc.oc_alinear_desde_odoo(p_id uuid, p_estado text, p_total numeric default null)
returns void language plpgsql security definer set search_path to 'sgc','pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('compras')) then raise exception 'Requiere el módulo compras' using errcode = '42501'; end if;
  if not exists (select 1 from sgc.ordenes_compra where id = p_id and odoo_id is not null) then
    raise exception 'La orden no existe o aún no está publicada en Odoo.' using errcode = 'P0002';
  end if;
  update sgc.ordenes_compra set estado = coalesce(nullif(btrim(p_estado), ''), estado), total = coalesce(p_total, total),
         odoo_ultima_sync = now(), updated_at = now() where id = p_id;
end $$;
revoke all on function sgc.oc_alinear_desde_odoo(uuid, text, numeric) from public, anon;
grant execute on function sgc.oc_alinear_desde_odoo(uuid, text, numeric) to authenticated;
