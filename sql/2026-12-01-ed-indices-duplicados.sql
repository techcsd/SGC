-- 2026-12-01 -- PROMPT-162 F2 (ED7): quita 3 indices DUPLICADOS identicos (advisor duplicate_index en prod).
-- Cada par es identico (misma tabla, columna y predicado parcial): se conserva uno. Sin tocar datos.
-- Reversa: sql/_reversa/2026-12-01-ed-indices-duplicados.reversa.sql
begin;
set local lock_timeout = '3s';
drop index if exists sgc.ix_detalle_salidas_origen_item_id;
drop index if exists sgc.ix_salidas_inventario_destino_almacen_id;
drop index if exists sgc.ix_solicitud_material_items_articulo_despacho_id;
commit;
