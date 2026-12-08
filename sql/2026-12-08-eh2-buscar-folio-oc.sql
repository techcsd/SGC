-- EH2 — «OC-202612-0010»: buscar_folio también encuentra órdenes de compra (no solo requisiciones)
-- y devuelve su odoo_id para consultar el estado en vivo. Aditiva (create or replace, misma firma).
-- Reversa: sql/_reversa/2026-12-08-eh2-buscar-folio-oc.sql.
create or replace function sgc.buscar_folio(p_folio text)
returns jsonb
language plpgsql stable security definer
set search_path to 'sgc','pg_temp'
as $function$
declare v_num bigint; v_txt text := upper(btrim(coalesce(p_folio, ''))); v_req jsonb; v_oc jsonb;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('inventario') or sgc.tiene_modulo('compras')) then
    raise exception 'Requiere el módulo inventario o compras' using errcode = '42501';
  end if;
  -- Orden de compra: «OC-202612-0010» (o la parte final); solo si el texto trae «OC».
  if v_txt like 'OC%' and (sgc.is_admin() or sgc.tiene_modulo('compras')) then
    select coalesce(jsonb_agg(jsonb_build_object(
      'tipo', 'orden_compra', 'id', o.id, 'codigo', o.numero, 'estado', o.estado, 'total', o.total,
      'odoo_id', o.odoo_id, 'ruta', '/compras/ordenes/' || o.id::text)), '[]'::jsonb)
    into v_oc
    from sgc.ordenes_compra o
    where upper(o.numero) = v_txt or upper(o.numero) like '%' || v_txt;
    if jsonb_array_length(v_oc) > 0 then return v_oc; end if;
  end if;
  v_num := nullif(regexp_replace(v_txt, '\D', '', 'g'), '')::bigint;
  if v_num is null then return '[]'::jsonb; end if;
  select coalesce(jsonb_agg(jsonb_build_object(
      'tipo', 'requisicion', 'id', s.id, 'codigo', 'REQ-' || lpad(s.folio::text, 6, '0'),
      'estado', s.estado, 'obra', p.nombre, 'ruta', '/inventario/requisiciones?req=' || s.id::text)), '[]'::jsonb)
  into v_req
  from sgc.solicitudes_material s left join sgc.proyectos p on p.id = s.proyecto_id
  where s.folio = v_num;
  return v_req;
end;
$function$;
grant execute on function sgc.buscar_folio(text) to authenticated;
