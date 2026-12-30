-- Reversa EO7. Re-aplicar antes reunion_detalle de sql/2026-12-29-eo4-reunion-nota-fotos.sql.
drop function if exists sgc.reunion_hablantes_guardar(uuid, jsonb);
drop table if exists sgc.reunion_hablantes;
drop function if exists sgc.reunion_puede_procesar(uuid);
alter table sgc.reunion_acuerdos drop column if exists responsable_sugerido, drop column if exists responsable_estado;
drop function if exists sgc.reunion_acuerdo_responsable(uuid, uuid);
