-- Reversa EM11.6: quita la columna; re-aplicar agente_mi_panel de sql/2026-12-18-ek1-agentes-personales.sql si hace falta.
alter table sgc.agente_entregables drop column if exists ruta;
