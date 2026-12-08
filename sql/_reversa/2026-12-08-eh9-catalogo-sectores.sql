-- Reversa EH9: desactiva (no borra) los sectores sembrados por EH9 que ningún registro usa.
-- Ajusta p_desde al id máximo de sectores anterior a EH9 (en prod: el máximo previo a la migración).
update sgc.sectores set activo = false
where created_by is null and municipio_id in (3, 5, 6, 7, 8, 9, 10) and created_at >= timestamptz '2026-12-08';
