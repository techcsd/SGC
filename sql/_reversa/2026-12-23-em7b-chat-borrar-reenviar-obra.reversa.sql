-- Reversa EM7b: quita las RPC nuevas y vuelve listar_mensajes/listar_conversaciones a su firma anterior (ver sql/2026-12-23-em7-listar-conversaciones-ultimo-autor.sql y reversa).
-- Las columnas (mensajes.deleted_at/reenviado_de, conversaciones.proyecto_id) se conservan (datos).
drop function if exists sgc.borrar_mensaje(uuid);
drop function if exists sgc.reenviar_mensaje(uuid, uuid, uuid);
drop function if exists sgc.conversacion_asignar_obra(uuid, uuid);
