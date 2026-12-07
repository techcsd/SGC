-- EF3 (R3 de Raykler) — «No tengo cómo editar la orden de compra».
-- RPC sgc.oc_actualizar: edita una OC en BORRADOR que NO esté publicada en Odoo (odoo_id null).
--  · Actualiza cabecera (proveedor, destino/obra, fechas, notas, impuesto) y concilia los renglones EN LA MISMA transacción:
--    los que traen `id` se actualizan, los nuevos se insertan y los que ya no vienen se eliminan (así no se rompen los
--    vínculos que cuelgan del renglón: identidad Odoo, solicitud de producto, recepciones).
--  · Recalcula subtotal/impuesto/total en el servidor (no confía en el cliente).
--  · Conserva el vínculo con la solicitud de compra (se edita la MISMA fila; solicitudes_compra.orden_compra_id no cambia).
--  · Auditoría: los triggers trg_auditoria de ordenes_compra y orden_compra_items registran cada cambio con el usuario.
--  · Estado distinto de borrador, o con odoo_id → error claro en español. Mismo permiso que actualizar_estado_orden.
-- Reversa: sql/_reversa/2026-12-04-ef3-oc-actualizar.sql
create or replace function sgc.oc_actualizar(
  p_orden_id uuid,
  p_proveedor_id uuid,
  p_proyecto_id uuid,
  p_fecha date,
  p_fecha_entrega_esperada date,
  p_notas text,
  p_destino text,
  p_aplica_impuesto boolean,
  p_items jsonb
) returns uuid
language plpgsql
security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_oc sgc.ordenes_compra%rowtype;
  v_destino text := coalesce(p_destino, 'proyecto');
  v_subtotal numeric := 0; v_impuesto numeric := 0; v_total numeric := 0;
  v_ids uuid[];
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not (sgc.is_admin() or sgc.tiene_modulo('compras')) then
    raise exception 'No autorizado para editar órdenes de compra.';
  end if;

  select * into v_oc from sgc.ordenes_compra where id = p_orden_id for update;
  if not found then raise exception 'Orden no encontrada.'; end if;
  if v_oc.odoo_id is not null then
    raise exception 'Esta orden ya está publicada en Odoo y no se puede editar aquí: cancélala y rehazla.';
  end if;
  if v_oc.estado <> 'borrador' then
    raise exception 'No se puede editar una orden %: solo las órdenes en borrador.', replace(v_oc.estado, '_', ' ');
  end if;
  if p_proveedor_id is null then raise exception 'Elige el proveedor.'; end if;
  if v_destino not in ('proyecto', 'oficina') then raise exception 'Destino no válido.'; end if;
  if v_destino = 'proyecto' and p_proyecto_id is null then raise exception 'Elige la obra de destino.'; end if;
  if p_items is null or jsonb_typeof(p_items) <> 'array' or jsonb_array_length(p_items) = 0 then
    raise exception 'La orden debe tener al menos un renglón.';
  end if;
  if exists (select 1 from jsonb_array_elements(p_items) i
              where coalesce(nullif(i->>'descripcion', ''), '') = ''
                 or coalesce((i->>'cantidad')::numeric, 0) <= 0
                 or coalesce((i->>'precio_unitario')::numeric, -1) < 0) then
    raise exception 'Cada renglón necesita descripción, cantidad mayor que 0 y un precio válido.';
  end if;
  -- Los ids que vienen deben ser renglones de ESTA orden.
  select array_agg(nullif(i->>'id', '')::uuid) filter (where nullif(i->>'id', '') is not null) into v_ids
    from jsonb_array_elements(p_items) i;
  if v_ids is not null and exists (select 1 from unnest(v_ids) x where not exists
      (select 1 from sgc.orden_compra_items oi where oi.id = x and oi.orden_id = p_orden_id)) then
    raise exception 'Un renglón no pertenece a esta orden.';
  end if;

  -- Renglones: fuera los que ya no vienen, se actualizan los existentes, se insertan los nuevos.
  delete from sgc.orden_compra_items where orden_id = p_orden_id and (v_ids is null or id <> all (v_ids));
  update sgc.orden_compra_items oi
     set articulo_id = nullif(i->>'articulo_id', '')::uuid,
         descripcion = i->>'descripcion',
         cantidad = (i->>'cantidad')::numeric,
         precio_unitario = (i->>'precio_unitario')::numeric,
         total = round((i->>'cantidad')::numeric * (i->>'precio_unitario')::numeric, 2)
    from jsonb_array_elements(p_items) i
   where oi.orden_id = p_orden_id and oi.id = nullif(i->>'id', '')::uuid;
  insert into sgc.orden_compra_items (orden_id, articulo_id, descripcion, cantidad, precio_unitario, total)
  select p_orden_id, nullif(i->>'articulo_id', '')::uuid, i->>'descripcion', (i->>'cantidad')::numeric,
         (i->>'precio_unitario')::numeric, round((i->>'cantidad')::numeric * (i->>'precio_unitario')::numeric, 2)
    from jsonb_array_elements(p_items) i
   where nullif(i->>'id', '') is null;

  select coalesce(sum(total), 0) into v_subtotal from sgc.orden_compra_items where orden_id = p_orden_id;
  v_impuesto := case when coalesce(p_aplica_impuesto, true) then round(v_subtotal * 0.18, 2) else 0 end;
  v_total := v_subtotal + v_impuesto;

  update sgc.ordenes_compra
     set proveedor_id = p_proveedor_id,
         proyecto_id = case when v_destino = 'oficina' then null else p_proyecto_id end,
         destino = v_destino,
         fecha = coalesce(p_fecha, fecha),
         fecha_entrega_esperada = p_fecha_entrega_esperada,
         notas = nullif(btrim(coalesce(p_notas, '')), ''),
         aplica_impuesto = coalesce(p_aplica_impuesto, true),
         subtotal = v_subtotal, impuesto = v_impuesto, total = v_total,
         updated_at = now()
   where id = p_orden_id;
  return p_orden_id;
end;
$function$;

revoke all on function sgc.oc_actualizar(uuid, uuid, uuid, date, date, text, text, boolean, jsonb) from public, anon;
grant execute on function sgc.oc_actualizar(uuid, uuid, uuid, date, date, text, text, boolean, jsonb) to authenticated, service_role;
