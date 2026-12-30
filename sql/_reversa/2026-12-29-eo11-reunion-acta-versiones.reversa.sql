drop function if exists sgc.reunion_acta_versionar(uuid, uuid);
drop table if exists sgc.reunion_actas_versiones;
alter table sgc.reunion_grabaciones drop column if exists reemplazar_aprobada;
