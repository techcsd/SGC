create index if not exists ix_detalle_salidas_origen_item_id on sgc.detalle_salidas using btree (origen_item_id) where (origen_item_id is not null);
create index if not exists ix_salidas_inventario_destino_almacen_id on sgc.salidas_inventario using btree (destino_almacen_id) where (destino_almacen_id is not null);
create index if not exists ix_solicitud_material_items_articulo_despacho_id on sgc.solicitud_material_items using btree (articulo_despacho_id) where (articulo_despacho_id is not null);
