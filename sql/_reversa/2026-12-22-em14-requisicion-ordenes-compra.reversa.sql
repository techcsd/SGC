-- Reversa EM14
drop function if exists sgc.requisicion_cerrar_ref(text, text);
drop function if exists sgc.requisicion_ordenes_de(text);
drop function if exists sgc.requisicion_desvincular_oc(text, text);
drop function if exists sgc.requisicion_vincular_oc(text, text[], text);
drop function if exists sgc._requisicion_id_de(text);
drop table if exists sgc.requisicion_ordenes_compra;
