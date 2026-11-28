-- REVERSA de sql/2026-11-28-eb-f8-oficina3d-auditoria.sql (NO ejecutar sin decision humana). Las filas de auditoria ya escritas se conservan.
begin;
drop function if exists sgc.agente_oficina_registrar(text, text, jsonb);
commit;
