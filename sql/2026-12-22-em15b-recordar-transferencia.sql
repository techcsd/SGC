-- EM15b: «Recordarle» al chofer que aún no aceptó una transferencia de conduce (Flota › Transferencias pendientes).
-- Solo quien puede ver/gestionar las transferencias pendientes (flota elevado, inventario o admin). Una vez cada 30 min por transferencia.
create or replace function sgc.recordar_transferencia_conduce(p_id uuid)
returns void language plpgsql security definer set search_path = sgc, pg_temp as $$
declare t sgc.conduce_transferencias%rowtype; v_dest uuid; v_cod text;
begin
  if not (sgc.is_admin() or sgc.tiene_modulo('inventario') or sgc.es_flota_elevado()) then
    raise exception 'No tienes permiso para recordar transferencias.' using errcode = '42501'; end if;
  select * into t from sgc.conduce_transferencias where id = p_id for update;
  if not found or t.estado <> 'ofrecida' then raise exception 'Esa transferencia ya no está pendiente.' using errcode = 'P0001'; end if;
  if t.recordada_receptor_en is not null and t.recordada_receptor_en > now() - interval '30 minutes' then
    raise exception 'Ya se le recordó hace poco; espera unos minutos.' using errcode = 'P0001'; end if;
  select usuario_id into v_dest from sgc.conductores where id = t.a_conductor_id;
  if v_dest is null then raise exception 'Ese chofer no tiene usuario en el sistema.' using errcode = 'P0001'; end if;
  v_cod := 'CND-' || upper(left(t.salida_id::text, 8));
  perform sgc.notificar(v_dest, 'transporte', 'Tienes un conduce por aceptar',
    format('Te ofrecieron el conduce %s. Ábrelo en la app y acéptalo (foto y firma) para que quede a tu nombre.', v_cod), '/transporte/conduce-transferencias');
  update sgc.conduce_transferencias set recordada_receptor_en = now() where id = p_id;
end $$;
revoke all on function sgc.recordar_transferencia_conduce(uuid) from public, anon;
grant execute on function sgc.recordar_transferencia_conduce(uuid) to authenticated, service_role;
