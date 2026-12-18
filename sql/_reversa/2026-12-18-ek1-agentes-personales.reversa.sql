-- Reversa de ek1-agentes-personales (solo dev/pruebas: BORRA recordatorios, preguntas, hechos y entregas de los agentes).
-- Restaura agente_destinatarios a la regla escrita en SQL (ED) y el check de tipo de conversaciones.
begin;
select cron.unschedule(jobname) from cron.job where jobname in ('agente-personal-motor','agente-personal-conciliar','agente-personal-generar');
drop trigger if exists agente_chat_disparar on sgc.mensajes;
drop function if exists sgc.tg_agente_chat_disparar();
delete from sgc.mensajes where conversacion_id in (select id from sgc.conversaciones where tipo = 'agente');
delete from sgc.conversacion_participantes where conversacion_id in (select id from sgc.conversaciones where tipo = 'agente');
delete from sgc.conversaciones where tipo = 'agente';
drop policy if exists "conversaciones: select" on sgc.conversaciones;
create policy "conversaciones: select" on sgc.conversaciones for select to authenticated
  using ((select sgc.is_admin()) or sgc.es_participante(id));
alter table sgc.conversaciones drop constraint if exists conversaciones_tipo_check;
alter table sgc.conversaciones add constraint conversaciones_tipo_check check (tipo in ('directa','grupo'));
drop policy if exists "mensajes: insert" on sgc.mensajes;
create policy "mensajes: insert" on sgc.mensajes for insert to authenticated
  with check (autor_id = (select auth.uid()) and sgc.es_participante(conversacion_id));
create or replace function sgc.contar_mensajes_no_leidos() returns integer
language sql stable security definer set search_path to 'sgc' as $$
  select coalesce(count(m.id), 0)::int
  from sgc.mensajes m
  join sgc.conversacion_participantes p
    on p.conversacion_id = m.conversacion_id and p.usuario_id = auth.uid()
  where m.created_at > p.last_read_at and m.autor_id <> auth.uid();
$$;
drop function if exists sgc.agente_conversacion_mia();
drop function if exists sgc.push_registrar_producto(text, text, text);
alter table sgc.device_tokens drop column if exists producto;
alter table sgc.push_suscripciones_web drop column if exists producto;
delete from sgc.parametros where clave = 'agente_personal_tope_diario_usd';
delete from sgc.envios_automaticos where familia = 'agentes_personales';
-- EK-H2: vuelve la regla fija
create or replace function sgc.agente_destinatarios(p_ambito text)
returns uuid[] language sql stable security definer set search_path to 'sgc','pg_temp'
as $$
  select coalesce(array_agg(distinct u.id), '{}')
  from sgc.usuarios u
  join sgc.usuarios_roles ur on ur.usuario_id = u.id
  join sgc.roles r on r.id = ur.rol_id
  where u.activo and not coalesce(u.es_prueba, false)
    and ((p_ambito = 'flota' and r.codigo in ('jefe_flota','logistica'))
      or (p_ambito = 'inventario' and (r.codigo in ('guarda_almacen','coord_compras','logistica')
           or (r.codigo = 'jefe_flota' and 'inventario' = any(r.modulos)))));
$$;
drop trigger if exists agente_hecho_bitacora on sgc.bitacoras;
drop trigger if exists agente_hecho_informe on sgc.informes_semanales;
drop trigger if exists agente_hecho_requisicion on sgc.solicitudes_material;
drop trigger if exists agente_hecho_tarea on sgc.tareas;
drop trigger if exists agente_hecho_personal_doc on sgc.personal_documentos;
drop trigger if exists agente_hecho_documento on sgc.documentos_generados;
drop trigger if exists agente_hecho_combustible on sgc.registros_combustible;
drop trigger if exists agente_hecho_checklist on sgc.checklists_vehiculo;
drop trigger if exists agente_personal_alta on sgc.usuarios;
drop trigger if exists agente_plantilla_rol_nuevo on sgc.roles;
drop function if exists sgc.tg_agente_hecho_bitacora(), sgc.tg_agente_hecho_informe(), sgc.tg_agente_hecho_requisicion(),
  sgc.tg_agente_hecho_tarea(), sgc.tg_agente_hecho_personal_doc(), sgc.tg_agente_hecho_documento(),
  sgc.tg_agente_hecho_combustible(), sgc.tg_agente_hecho_checklist(), sgc.tg_agente_personal_alta(), sgc.tg_agente_plantilla_rol_nuevo();
drop function if exists sgc.agente_mi_equipo(), sgc.agente_mi_panel(), sgc.agente_ajustes_guardar(jsonb, boolean),
  sgc.agente_entrega_marcar_manual(uuid, text), sgc.agente_solicitud_cancelar(uuid), sgc.agente_solicitud_responder(uuid, text),
  sgc.agente_solicitud_crear(uuid, text, jsonb), sgc.agente_recordatorio_cancelar(uuid), sgc.agente_recordatorio_hecho(uuid),
  sgc.agente_recordatorio_posponer(uuid, integer), sgc.agente_recordatorio_crear(text, timestamptz, jsonb, text),
  sgc.agente_entregas_reconciliar(), sgc.agente_entregas_generar(date, date), sgc.agente_puede_ver_hecho(uuid, uuid),
  sgc.agente_registrar_hecho(text, uuid, uuid, text, uuid, text, timestamptz, text), sgc.agente_cerrar_entregas_por_hecho(uuid, text),
  sgc.agente_log_error(text, text), sgc.agente_periodo_de(text, date), sgc.agente_usuario_tiene_modulo(uuid, text[]),
  sgc.agente_usuario_tiene_rol(uuid, text[]);
drop table if exists sgc.agente_informes_personales, sgc.agente_solicitudes, sgc.agente_recordatorios, sgc.agente_hechos,
  sgc.agente_entregas, sgc.agente_entregables, sgc.agente_personal, sgc.agente_plantillas_rol;
delete from sgc.agentes where clave = 'personal';
alter table sgc.agentes drop constraint if exists agentes_clave_check;
alter table sgc.agentes add constraint agentes_clave_check check (clave in (
  'vigia','capataz','soporte','auditor','escriba','cronista','pendientes','ingeniero','guardian',
  'vigia_flota','auditor_combustible','vigia_almacen','conciliador_odoo','resumen_raykler'));
alter table sgc.mensajes drop column if exists remitente_agente;
commit;
