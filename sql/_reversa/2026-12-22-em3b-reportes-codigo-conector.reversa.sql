-- Reversa de EM3b: volver a la firma uuid. Re-aplicar las definiciones de sql/2026-10-24-cx2-conector-soporte-notas.sql,
-- sql/2026-10-29-db12-reportes-ia.sql y sql/2026-12-18-el2-reportes-voz.sql (detalle) tras:
drop function if exists sgc.detalle_reporte_soporte(text);
drop function if exists sgc.cambiar_estado_reporte(text, text, text);
drop function if exists sgc.reporte_ia_resumen(text);
drop function if exists sgc.listar_reportes_soporte(text, text, date, date, uuid, text, text, integer, timestamptz);
drop function if exists sgc._reporte_id_de(text);
