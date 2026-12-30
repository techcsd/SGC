-- Reversa de 2026-12-29-eo2-rrhh-ingreso.sql. Borra el checklist (no toca empleados, documentos ni tareas).
-- El CHECK de empleado_documentos.tipo se deja ampliado: estrecharlo fallaría si ya hay fotos o certificados subidos.
begin;
drop trigger if exists rrhh_ingreso_al_crear on sgc.empleados;
drop trigger if exists rrhh_ingreso_al_contratar on sgc.rrhh_candidatos;
drop function if exists sgc.tg_rrhh_ingreso_empleado();
drop function if exists sgc.tg_rrhh_ingreso_candidato();
drop function if exists sgc.rrhh_ingreso_pedir_drive(uuid, text[]);
drop function if exists sgc.rrhh_ingreso_iniciar(uuid);
drop function if exists sgc.rrhh_ingresos_listar(boolean);
drop function if exists sgc.rrhh_ingreso_marcar(uuid, text, uuid, text);
drop function if exists sgc.rrhh_ingreso_detalle(uuid);
drop function if exists sgc._rrhh_ingreso_items_vivos(uuid);
drop function if exists sgc._rrhh_ingreso_crear(uuid, text);
drop table if exists sgc.rrhh_ingreso_items;
drop table if exists sgc.rrhh_ingresos;
drop table if exists sgc.rrhh_ingreso_plantillas;
commit;
