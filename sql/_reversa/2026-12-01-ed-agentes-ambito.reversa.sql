-- Reversa SIN ejecutar de 2026-12-01-ed-agentes-ambito.sql
begin;
select cron.unschedule(jobname) from cron.job where jobname in ('agente-vigia-flota','agente-vigia-almacen','agente-auditor-combustible','agente-conciliador-odoo','agente-resumen-raykler');
delete from sgc.agente_eventos where agente_id in (select id from sgc.agentes where clave in ('vigia_flota','auditor_combustible','vigia_almacen','conciliador_odoo','resumen_raykler'));
delete from sgc.agente_hallazgos where agente_id in (select id from sgc.agentes where clave in ('vigia_flota','auditor_combustible','vigia_almacen','conciliador_odoo','resumen_raykler'));
delete from sgc.agente_acciones where agente_id in (select id from sgc.agentes where clave in ('vigia_flota','auditor_combustible','vigia_almacen','conciliador_odoo','resumen_raykler'));
delete from sgc.agentes where clave in ('vigia_flota','auditor_combustible','vigia_almacen','conciliador_odoo','resumen_raykler');
alter policy "agentes: ver" on sgc.agentes using ((select sgc.is_admin()));
alter policy "agente_eventos: ver" on sgc.agente_eventos using ((select sgc.is_admin()));
alter policy "agente_hallazgos: ver" on sgc.agente_hallazgos using ((select sgc.is_admin()));
alter policy "agente_acciones: ver" on sgc.agente_acciones using ((select sgc.is_admin()));
alter policy "agente_aprobaciones: ver" on sgc.agente_aprobaciones using ((select sgc.is_admin()));
drop table if exists sgc.agente_informes_ambito;
drop index if exists sgc.uq_agente_hallazgos_dedupe_abierto;
alter table sgc.agente_hallazgos drop column if exists clave_dedupe, drop column if exists notificado_en, drop column if exists ruta;
drop function if exists sgc.agente_hallazgo_abrir(text,text,text,text,text,text,text);
drop function if exists sgc.agente_hallazgos_cerrar_ausentes(text,text[]);
drop function if exists sgc.agente_flota_datos(), sgc.agente_combustible_datos(), sgc.agente_almacen_datos(), sgc.agente_conciliador_datos(), sgc.agente_destinatarios(text);
-- Restaurar cuerpos EB-F8 (solo admin)
create or replace function sgc.agentes_pausas_leer() returns jsonb language plpgsql stable security definer set search_path to 'sgc','pg_temp' as $f$
begin if not (select sgc.is_admin()) then raise exception 'sin_permiso' using errcode='42501'; end if;
return coalesce((select jsonb_object_agg(a.clave, sgc.agente_pausado(a.clave)) from sgc.agentes a),'{}'::jsonb); end; $f$;
create or replace function sgc.agente_oficina_registrar(p_accion text, p_ref text, p_detalle jsonb default '{}'::jsonb) returns void language plpgsql security definer set search_path to 'sgc','pg_temp' as $f$
begin if not (select sgc.is_admin()) then raise exception 'sin_permiso' using errcode='42501'; end if;
if p_accion not in ('aprobar_zona_roja','rechazar_zona_roja','relanzar_tarea','rechazar_tarea','abrir_pr') then raise exception 'accion_invalida' using errcode='22023'; end if;
insert into sgc.auditoria(tabla, registro_id, accion, actor_id, cambios, datos_antes, datos_despues) values ('agentes_oficina', left(coalesce(p_ref,''),80),'UPDATE',auth.uid(),jsonb_build_object('accion',p_accion,'origen','oficina_3d'),'{}'::jsonb,jsonb_build_object('detalle',coalesce(p_detalle,'{}'::jsonb))); end; $f$;
drop function if exists sgc.agente_ambito_visible(uuid);
drop function if exists sgc.es_inventario_elevado();
alter table sgc.agentes drop constraint if exists agentes_clave_check;
alter table sgc.agentes add constraint agentes_clave_check check (clave in ('vigia','capataz','soporte','auditor','escriba','cronista','pendientes','ingeniero','guardian'));
alter table sgc.agentes drop constraint if exists agentes_ambito_check;
alter table sgc.agentes drop column if exists ambito;
commit;
