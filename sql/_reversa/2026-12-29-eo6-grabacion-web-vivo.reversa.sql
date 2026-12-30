-- Reversa EO6. Re-aplicar después reunion_grabacion_crear de sql/2026-12-16-ej4-reuniones-grabacion.sql.
update sgc.reunion_grabaciones set origen = 'web' where origen = 'web_vivo';
alter table sgc.reunion_grabaciones drop constraint if exists reunion_grabaciones_origen_check;
alter table sgc.reunion_grabaciones add constraint reunion_grabaciones_origen_check check (origen in ('app','web'));
