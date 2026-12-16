-- Reversa de 2026-12-16-ej3-vault-grant-responsable.sql (deja el Vault como estaba: roto por el grant faltante; solo para pruebas).
drop function if exists sgc.boveda_accesos_listar(timestamptz, timestamptz, text, uuid, uuid, text, int, int);
drop function if exists sgc.boveda_accesos_contadores();
revoke select (responsable_id) on sgc.boveda_entradas from authenticated;
notify pgrst, 'reload schema';
