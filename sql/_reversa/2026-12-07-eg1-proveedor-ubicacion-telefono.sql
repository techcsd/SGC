-- Reversa de EG1/EG6. Las columnas se conservan por defecto (no se pierden datos); descomentar para quitarlas.
drop function if exists sgc.tec_proveedor_crear(jsonb, text, text, text, text);
drop trigger if exists trg_tec_prov_ciudad on sgc.tec_proveedores;
drop function if exists sgc.tec_prov_ciudad_desde_ids();
-- buscar_tec_proveedores / tec_proveedor_detalle_asistente: volver a ejecutar sql/2026-11-24-ea1-tec-proveedores.sql (sección 10).
-- alter table sgc.tec_proveedores drop column if exists provincia_id, drop column if exists municipio_id,
--   drop column if exists sector_id, drop column if exists telefono, drop column if exists whatsapp, drop column if exists correo;
