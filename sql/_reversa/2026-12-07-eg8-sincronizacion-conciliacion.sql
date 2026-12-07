-- Reversa EG8: vuelve los eventos 'no_publica' a 'pendiente' y quita el tipo nuevo.
update sgc.odoo_eventos set estado = 'pendiente' where estado = 'no_publica';
alter table sgc.odoo_eventos drop constraint if exists odoo_eventos_estado_check;
alter table sgc.odoo_eventos add constraint odoo_eventos_estado_check
  check (estado in ('pendiente','procesando','completado','reintento','error','incierto','bloqueado','cancelado'));
delete from sgc.odoo_discrepancias where tipo = 'picking_a_cancelado';
alter table sgc.odoo_discrepancias drop constraint if exists odoo_discrepancias_tipo_check;
alter table sgc.odoo_discrepancias add constraint odoo_discrepancias_tipo_check
  check (tipo in ('sin_picking_a','picking_a_no_validado','cantidad_distinta','sin_picking_b','picking_b_no_validado','picking_huerfano','transito_vencido','fuera_de_canal','saldo_distinto'));
-- odoo_estado_sincronizacion y odoo_v1_capturar_evento_documento: volver a ejecutar sql/2026-11-23-dx12-odoo-herramientas-ia.sql y la definición previa del captor.
