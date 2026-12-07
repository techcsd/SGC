-- Reversa de EF5 (quita RPCs, acta y columnas nuevas; las asignaciones AF33 quedan intactas).
drop function if exists sgc.dotacion_acta_adjuntar(uuid, text);
drop function if exists sgc.dotacion_registrar_entrega(uuid, jsonb, text, text, date);
alter table sgc.empleado_asignaciones drop constraint if exists empleado_asignaciones_acta_fk;
alter table sgc.empleado_asignaciones drop column if exists acta_id;
alter table sgc.empleado_asignaciones drop column if exists talla;
alter table sgc.empleado_asignaciones drop constraint if exists empleado_asignaciones_cantidad_ck;
alter table sgc.empleado_asignaciones drop column if exists cantidad;
drop table if exists sgc.dotacion_actas;
