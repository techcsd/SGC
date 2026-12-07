-- Reversa de EG5: quita la RPC. Las compras ya registradas se conservan (datos); la marca se puede dejar.
drop function if exists sgc.compra_tec_registrar_realizada(uuid, text, date, jsonb, uuid, text);
-- alter table sgc.solicitudes_compra drop column if exists registro_posterior, drop column if exists fecha_compra;
