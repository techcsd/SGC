-- Reversa de REU1. Antes de correrla, volver a desplegar la versión anterior de `reunion-procesar`.
begin;
alter table sgc.reunion_grabacion_partes drop column if exists texto;
notify pgrst, 'reload schema';
commit;
