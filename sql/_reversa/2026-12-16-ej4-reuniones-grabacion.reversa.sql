-- Reversa de ej4-reuniones-grabacion (solo pruebas: borra grabaciones y partes).
drop view if exists sgc.reunion_audio_por_borrar;
drop function if exists sgc.reunion_grabacion_finalizar(uuid, int, int, jsonb);
drop function if exists sgc.reunion_grabacion_parte(uuid, int, text, int);
drop function if exists sgc.reunion_grabacion_crear(uuid, text, uuid, uuid[], boolean, text);
drop policy if exists "reuniones-audio: subir" on storage.objects;
drop policy if exists "reuniones-audio: leer" on storage.objects;
drop policy if exists "reuniones-audio: reemplazar" on storage.objects;
drop table if exists sgc.reunion_grabacion_partes;
drop table if exists sgc.reunion_grabaciones;
alter table sgc.reunion_actas drop column if exists costo_estimado, drop column if exists procesado_at, drop column if exists analisis,
  drop column if exists hablantes, drop column if exists transcripcion, drop column if exists origen;
