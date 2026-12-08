drop function if exists sgc.reporte_usuario_marcar_duplicado(uuid, uuid);
drop function if exists sgc.reporte_usuario_editar(uuid, text, text);
alter table sgc.reportes_usuario drop column if exists duplicado_de;
alter table sgc.reportes_usuario drop column if exists editado_en;
