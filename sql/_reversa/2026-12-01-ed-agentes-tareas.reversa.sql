-- Reversa de 2026-12-01-ed-agentes-tareas.sql
begin;
drop trigger if exists trg_ing_cerrar_lazo_reporte on sgc.agente_ingeniero_tareas;
drop function if exists sgc.ing_cerrar_lazo_reporte();
drop function if exists sgc.ing_tarea_crear_manual(text, text, text, jsonb, uuid);
-- las tareas manuales no caben en la restriccion anterior: se retiran (son solo cola de trabajo)
delete from sgc.agente_ingeniero_tareas where origen = 'xaviel';
alter table sgc.agente_ingeniero_tareas drop constraint if exists agente_ingeniero_tareas_origen_check;
alter table sgc.agente_ingeniero_tareas add constraint agente_ingeniero_tareas_origen_check
  check (origen in ('reporte_usuario','crash_app','error_web','barrido'));
alter table sgc.agente_ingeniero_tareas drop column if exists adjuntos;
alter table sgc.agente_ingeniero_tareas drop column if exists creada_por;
commit;
