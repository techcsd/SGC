-- Reversa de ej6-personal-fecha-nacimiento (solo para pruebas: borra los documentos legales generados).
drop table if exists sgc.personal_documentos;
alter table sgc.plantillas_documento drop column if exists huecos;
alter table sgc.personal_obra drop column if exists maestro_id;
alter table sgc.personal_obra drop column if exists fecha_nacimiento;
alter table sgc.plantillas_documento drop constraint if exists plantillas_documento_categoria_check;
alter table sgc.plantillas_documento add constraint plantillas_documento_categoria_check
  check (categoria = any (array['contrato','recibo_pago','orden_pago','carta_entrega','acta_incidencia','descargo','otro']));
update storage.buckets set allowed_mime_types = array_remove(allowed_mime_types, 'application/vnd.openxmlformats-officedocument.wordprocessingml.document') where id = 'personal-obra';
