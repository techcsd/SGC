-- Reversa de EF3: quita la RPC de edición de OC.
drop function if exists sgc.oc_actualizar(uuid, uuid, uuid, date, date, text, text, boolean, jsonb);
