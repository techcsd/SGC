-- 2026-11-28 -- PROMPT-158 F3 (EB-09): ubicacion de ORIGEN elegida en el conduce (salida de inventario).
-- Aditiva y compatible hacia atras: columna NULL = comportamiento de hoy (sale de la ubicacion de la bodega, bodegas.odoo_location_id).
-- Con valor, la edge odoo-sync publica el paso A del traslado desde esa ubicacion de Odoo. Hoy ninguna bodega tiene subdivisiones,
-- asi que nada cambia hasta que Chai las cree. Sin DROP. Reversa: sql/_reversa/2026-11-28-eb-f3-ubicacion-origen-salida.reversa.sql
begin;
set local lock_timeout = '3s';

alter table sgc.salidas_inventario
  add column if not exists ubicacion_origen_id uuid references sgc.bodega_ubicaciones(id) on delete set null;
comment on column sgc.salidas_inventario.ubicacion_origen_id is 'EB-09: ubicacion (sub-almacen de Odoo) desde la que sale el material. NULL = la ubicacion de la bodega.';
create index if not exists salidas_inventario_ubicacion_origen_idx on sgc.salidas_inventario (ubicacion_origen_id) where ubicacion_origen_id is not null;

-- La ubicacion debe pertenecer a la bodega de origen del conduce y estar activa (no se confia en el cliente).
create or replace function sgc.salidas_validar_ubicacion_origen()
returns trigger language plpgsql set search_path = sgc, pg_temp as $fn$
begin
  if new.ubicacion_origen_id is not null and (tg_op = 'INSERT' or new.ubicacion_origen_id is distinct from old.ubicacion_origen_id or new.bodega_id is distinct from old.bodega_id) then
    if not exists (select 1 from sgc.bodega_ubicaciones u where u.id = new.ubicacion_origen_id and u.bodega_id = new.bodega_id and u.activa) then
      raise exception 'La ubicacion de origen no pertenece al almacen de origen del conduce o esta inactiva.' using errcode = '23514';
    end if;
  end if;
  return new;
end $fn$;

drop trigger if exists salidas_validar_ubicacion_origen on sgc.salidas_inventario;
create trigger salidas_validar_ubicacion_origen before insert or update of ubicacion_origen_id, bodega_id on sgc.salidas_inventario
  for each row execute function sgc.salidas_validar_ubicacion_origen();

commit;
