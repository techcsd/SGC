-- HOTFIX web alquiler (hf4): grant estático de alquiler_reporte_guardar (la web ahora la llama; el guard audit-rpc-grants lo exige).
-- Idempotente: en prod/dev ya era ejecutable por authenticated (lo daba un bucle en em10); solo hace explícita la línea.
revoke all on function sgc.alquiler_reporte_guardar(uuid, uuid, date, time, time, integer, numeric, numeric, text, text, text, numeric, text) from public, anon;
grant execute on function sgc.alquiler_reporte_guardar(uuid, uuid, date, time, time, integer, numeric, numeric, text, text, text, numeric, text) to authenticated, service_role;
