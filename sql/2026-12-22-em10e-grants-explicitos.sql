-- EM10e: grants EXPLÍCITOS (el guardián audit-rpc-grants no ve los `execute format()` de em10/em14). Idempotente; no cambia permisos.
grant execute on function sgc.alquiler_cliente_guardar(uuid, text, text, text, text, text, text) to authenticated, service_role;
grant execute on function sgc.alquiler_contrato_crear(uuid, uuid, text, date, date, text, numeric, numeric, text, text, numeric, text) to authenticated, service_role;
grant execute on function sgc.alquiler_contrato_cerrar(uuid, numeric, date) to authenticated, service_role;
grant execute on function sgc.alquiler_reporte_revisar(uuid, text, text) to authenticated, service_role;
grant execute on function sgc.alquiler_estado_cuenta(uuid, date, date) to authenticated, service_role;
grant execute on function sgc.requisicion_ordenes_de(text) to authenticated, service_role;
grant execute on function sgc.requisicion_vincular_oc(text, text[], text) to authenticated, service_role;
grant execute on function sgc.requisicion_desvincular_oc(text, text) to authenticated, service_role;
