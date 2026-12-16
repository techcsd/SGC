-- Reversa de ej6-aseguramiento-solicitudes (solo pruebas: borra las solicitudes).
do $$ begin if exists (select 1 from pg_extension where extname='pg_cron') then perform cron.unschedule('sgc-aseguramiento-vencimientos') where exists (select 1 from cron.job where jobname='sgc-aseguramiento-vencimientos'); end if; end $$;
drop trigger if exists trg_personal_obra_baja_aseguramiento on sgc.personal_obra;
drop trigger if exists trg_personal_documentos_aseguramiento on sgc.personal_documentos;
drop function if exists sgc.tg_personal_obra_baja_aseguramiento();
drop function if exists sgc.tg_personal_documentos_aseguramiento();
drop function if exists sgc.aseguramiento_avisar_vencimientos();
drop function if exists sgc.aseguramiento_registrar_descarga(uuid[]);
drop function if exists sgc.aseguramiento_bandeja(text, text);
drop function if exists sgc.aseguramiento_responder(uuid, text);
drop function if exists sgc.aseguramiento_pedir_faltante(uuid, text);
drop function if exists sgc.aseguramiento_actualizar(uuid, text, text, text, date, text, text);
drop function if exists sgc.aseguramiento_solicitar(uuid, text);
drop function if exists sgc._aseg_crear(uuid, text, uuid, text);
drop function if exists sgc._aseg_evento(uuid, text, text);
drop table if exists sgc.personal_aseguramiento_eventos;
drop table if exists sgc.personal_aseguramiento_solicitudes;
update sgc.roles set permisos = permisos - 'rrhh.aseguramiento' where codigo = 'abogado';
