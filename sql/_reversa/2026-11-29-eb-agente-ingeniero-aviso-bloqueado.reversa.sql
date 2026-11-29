-- Reversa de 2026-11-29-eb-agente-ingeniero-aviso-bloqueado.sql (NO se ejecuta sola).
begin;
drop trigger if exists agente_ingeniero_aviso_bloqueo on sgc.agente_ingeniero_tareas;
drop function if exists sgc.agente_ingeniero_avisar_bloqueo();
update sgc.notif_tipo set activo = false where tipo = 'agente_ingeniero_bloqueado';
commit;
