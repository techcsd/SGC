-- Reversa de 2026-12-14-ei3-pase-lista-carnet.sql
drop function if exists sgc.personal_obra_pase_lista_no_coincide(uuid, uuid, text);
drop function if exists sgc.personal_obra_pase_lista_marcar(uuid, uuid, text);
drop function if exists sgc.personal_obra_verificar_carnet(text, uuid);
drop table if exists sgc.personal_obra_pase_lista_eventos;
update sgc.personal_obra_levantamiento_lineas set origen = 'marcado' where origen = 'carnet';
alter table sgc.personal_obra_levantamiento_lineas drop constraint if exists personal_obra_levantamiento_lineas_origen_check;
alter table sgc.personal_obra_levantamiento_lineas add constraint personal_obra_levantamiento_lineas_origen_check check (origen in ('registro','marcado'));
