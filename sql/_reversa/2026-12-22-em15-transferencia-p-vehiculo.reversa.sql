-- Reversa: re-aplicar sql/2026-12-18-el4-transferencia-vehiculo.sql (1 arg) y la definición previa de aceptar_transferencia_conduce (3 args) tras:
drop function if exists sgc.aceptar_transferencia_conduce(uuid, text, text, uuid);
drop function if exists sgc.conduce_asegurar_ruta(uuid, uuid);
