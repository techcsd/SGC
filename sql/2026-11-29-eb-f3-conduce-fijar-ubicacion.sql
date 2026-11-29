-- 2026-11-29 -- EB F3: contrato para que la app fije la ubicacion de ORIGEN de un conduce ya creado
-- (requisicion aprobada / creacion de conduce). Es lo mismo que hace la web con un UPDATE, pero como RPC estable.
-- SECURITY INVOKER a proposito: corre con la RLS del usuario y el trigger salidas_validar_ubicacion_origen (misma bodega + activa).
-- Rechaza si el conduce ya se publico en Odoo (odoo_sync_estado = 'sincronizado'). NULL limpia la ubicacion. Aditiva, sin DROP.
-- Reversa: sql/_reversa/2026-11-29-eb-f3-conduce-fijar-ubicacion.reversa.sql
begin;
set local lock_timeout = '3s';

create or replace function sgc.conduce_fijar_ubicacion_origen(p_salida_id uuid, p_ubicacion_id uuid)
returns void language plpgsql security invoker set search_path = sgc, pg_temp as $fn$
declare v_n int; v_estado text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select odoo_sync_estado into v_estado from sgc.salidas_inventario where id = p_salida_id;
  if not found then raise exception 'Conduce no encontrado o sin acceso' using errcode = 'P0002'; end if;
  if v_estado = 'sincronizado' then
    raise exception 'El conduce ya se publico en Odoo: la ubicacion de origen ya no se puede cambiar.' using errcode = '23514';
  end if;
  update sgc.salidas_inventario set ubicacion_origen_id = p_ubicacion_id where id = p_salida_id;
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'No tienes permiso para editar este conduce' using errcode = '42501'; end if;
end $fn$;

revoke all on function sgc.conduce_fijar_ubicacion_origen(uuid, uuid) from public, anon;
grant execute on function sgc.conduce_fijar_ubicacion_origen(uuid, uuid) to authenticated, service_role;

commit;
