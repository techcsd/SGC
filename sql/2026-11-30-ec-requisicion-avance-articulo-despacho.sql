-- EC (30-nov-2026, hotfix reporte d9775dc4 de Raykler: «no se reemplaza el producto») — requisicion_avance debe mostrar
-- (y devolver) el artículo que realmente se DESPACHA, no el que se pidió.
-- Causa: reemplazar_articulo_renglon_requisicion SÍ guarda articulo_despacho_id (comprobado en prod con REQ-000191:
-- ARNES SEGURIDAD → ARNES WADFOW ODOO-743), pero requisicion_avance seguía devolviendo smi.articulo_id y la descripción
-- escrita al pedir. Resultado: «Avance de despacho» parecía no haber cambiado y «Crear conduce desde esta requisición»
-- prellenaba el artículo VIEJO (salidas.ts usa a.articulo_id de este RPC).
-- Arreglo: mismas columnas y firma (backward-compatible); articulo_id y descripcion salen del artículo de despacho cuando existe.
-- ADITIVO: create or replace de una función de solo lectura. Sin datos tocados. Aplicar primero en dev (--env dev).

create or replace function sgc.requisicion_avance(p_solicitud_id uuid)
returns table(articulo_id uuid, descripcion text, unidad text, talla text, solicitado numeric, despachado numeric, cubierto numeric, pendiente numeric, estado text, item_id uuid)
language sql stable security definer
set search_path to 'sgc', 'pg_temp'
as $function$
  select coalesce(smi.articulo_despacho_id, smi.articulo_id) as articulo_id,
         case
           when smi.articulo_despacho_id is not null and smi.articulo_despacho_id is distinct from smi.articulo_id
             then coalesce(ad.nombre, nullif(btrim(smi.descripcion),''), a.nombre, '—')
           else coalesce(nullif(btrim(smi.descripcion),''), a.nombre, ad.nombre, '—')
         end as descripcion,
         smi.unidad, smi.talla,
         coalesce(smi.cantidad, 0)                 as solicitado,
         sgc.requisicion_item_despachado(smi.id)   as despachado,
         sgc.requisicion_item_cubierto(smi.id)     as cubierto,
         sgc.requisicion_item_pendiente(smi.id)    as pendiente,
         coalesce(smi.estado,'pendiente')          as estado,
         smi.id                                    as item_id
  from sgc.solicitud_material_items smi
  left join sgc.articulos a on a.id = smi.articulo_id
  left join sgc.articulos ad on ad.id = smi.articulo_despacho_id
  where smi.solicitud_id = p_solicitud_id
  order by descripcion;
$function$;
grant execute on function sgc.requisicion_avance(uuid) to authenticated, service_role;
