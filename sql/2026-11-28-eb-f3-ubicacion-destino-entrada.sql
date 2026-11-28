-- 2026-11-28 -- PROMPT-158 F3 (EB-09): ubicacion de DESTINO elegida en la entrada (recepcion libre, sin OC).
-- Aditiva y compatible hacia atras: columna NULL = comportamiento de hoy (entra a la ubicacion de la bodega). Con valor, la edge
-- odoo-sync publica la recepcion libre (proveedor -> almacen) hacia esa ubicacion de Odoo. Las recepciones de OC NO la usan: Odoo
-- decide el destino del picking de la orden. Hoy ninguna bodega tiene subdivisiones. Sin DROP.
-- Reversa: sql/_reversa/2026-11-28-eb-f3-ubicacion-destino-entrada.reversa.sql
begin;
set local lock_timeout = '3s';

alter table sgc.entradas_inventario
  add column if not exists ubicacion_destino_id uuid references sgc.bodega_ubicaciones(id) on delete set null;
comment on column sgc.entradas_inventario.ubicacion_destino_id is 'EB-09: ubicacion (sub-almacen de Odoo) a la que entra el material (solo recepcion libre). NULL = la ubicacion de la bodega.';
create index if not exists entradas_inventario_ubicacion_destino_idx on sgc.entradas_inventario (ubicacion_destino_id) where ubicacion_destino_id is not null;

create or replace function sgc.entradas_validar_ubicacion_destino()
returns trigger language plpgsql set search_path = sgc, pg_temp as $fn$
begin
  if new.ubicacion_destino_id is not null and (tg_op = 'INSERT' or new.ubicacion_destino_id is distinct from old.ubicacion_destino_id or new.bodega_id is distinct from old.bodega_id) then
    if not exists (select 1 from sgc.bodega_ubicaciones u where u.id = new.ubicacion_destino_id and u.bodega_id = new.bodega_id and u.activa) then
      raise exception 'La ubicacion de destino no pertenece al almacen de la entrada o esta inactiva.' using errcode = '23514';
    end if;
  end if;
  return new;
end $fn$;

drop trigger if exists entradas_validar_ubicacion_destino on sgc.entradas_inventario;
create trigger entradas_validar_ubicacion_destino before insert or update of ubicacion_destino_id, bodega_id on sgc.entradas_inventario
  for each row execute function sgc.entradas_validar_ubicacion_destino();

commit;
