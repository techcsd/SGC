-- EM22 (BM4): grant explícito de dos RPC de alquiler que la app llama. em10 ya las otorgaba con un bucle format(),
-- que audit-rpc-grants (análisis estático) no puede leer y por eso frenaba el build local. No cambia permisos.
grant execute on function sgc.alquiler_mis_contratos() to authenticated, service_role;
grant execute on function sgc.alquiler_reporte_confirmar(uuid) to authenticated, service_role;
