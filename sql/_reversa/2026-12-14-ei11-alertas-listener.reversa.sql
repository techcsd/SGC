-- Reversa de 2026-12-14-ei11-alertas-listener.sql
drop function if exists sgc.wa_listener_retirar(text, boolean);
drop table if exists sgc.wa_vinculacion;
drop function if exists sgc.alerta_infra_tomar_pendientes();
drop function if exists sgc.alerta_infra_puede_enviar(text, text, integer);
drop table if exists sgc.alertas_infra_log;
alter table sgc.wa_listener_estado drop column if exists estado_desde, drop column if exists retirado;
alter table sgc.wa_config drop column if exists recordatorio_latido_horas;
