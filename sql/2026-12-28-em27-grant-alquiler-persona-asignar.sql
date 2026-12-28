-- EM27 (BM4): grant explícito de la RPC que la web empieza a llamar para poner como operador a personal propio.
-- em10 ya lo otorgaba con un bucle format() que audit-rpc-grants (análisis estático) no lee. No cambia permisos.
grant execute on function sgc.alquiler_persona_asignar(uuid, uuid, text, boolean) to authenticated, service_role;
