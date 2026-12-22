-- Reversa de EM3: quita la función, el default y la restricción; deja la columna (los códigos ya dados no se pierden).
drop function if exists sgc.reporte_por_codigo(text);
alter table sgc.reportes_usuario alter column codigo drop default;
alter table sgc.reportes_usuario alter column codigo drop not null;
alter table sgc.reportes_usuario drop constraint if exists reportes_usuario_codigo_key;
-- La secuencia se conserva para no reutilizar números.
