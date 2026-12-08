-- Reversa de EG2/EG3: vuelve a las firmas de CZ1 y quita trigger/helper. Las columnas nuevas se conservan (datos).
drop trigger if exists trg_tec_cot_enlazar_proveedor on sgc.tec_cotizaciones;
drop function if exists sgc.tec_cot_enlazar_proveedor();
drop function if exists sgc.cotizacion_crear(text, text, date, text, numeric, numeric, numeric, text, text, jsonb, numeric, text, uuid, text, text, text, text);
drop function if exists sgc.cotizacion_actualizar(uuid, text, text, date, text, numeric, numeric, numeric, text, uuid, text, text, text, text);
-- Luego volver a ejecutar sgc.cotizacion_crear / cotizacion_actualizar de sql/2026-10-26-cz1-cotizaciones.sql.
-- alter table sgc.tec_cotizaciones drop column if exists detalle_texto, drop column if exists numero, drop column if exists vigencia, drop column if exists condiciones;
