-- Reversa de EN1.
begin;

CREATE OR REPLACE FUNCTION sgc.completar_mantenimiento(p_id uuid, p_km integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_veh uuid; v_km int;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not (sgc.is_admin() or sgc.tiene_modulo('flota')) then raise exception 'No autorizado'; end if;

  select vehiculo_id, coalesce(p_km, kilometraje_al_mantenimiento)
    into v_veh, v_km
  from sgc.mantenimientos where id = p_id;
  if v_veh is null then raise exception 'Mantenimiento no encontrado'; end if;

  -- P7 — el km del mantenimiento avanza el odómetro real (no retrocede) ANTES de
  -- completar, para que trg_mant_km_ultimo vea el odómetro ya avanzado.
  if v_km is not null then
    perform sgc.avanzar_odometro(v_veh, v_km);
  end if;

  -- Al pasar a 'completado' el trigger trg_mant_km_ultimo actualiza el ciclo
  -- (solo si es preventivo/incluye_preventivo y km ≤ odómetro) y auto-resuelve avisos.
  update sgc.mantenimientos
     set estado = 'completado',
         kilometraje_al_mantenimiento = coalesce(p_km, kilometraje_al_mantenimiento)
   where id = p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION sgc.tg_mant_km_ultimo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_odo int;
begin
  if NEW.estado = 'completado'
     and (NEW.tipo = 'preventivo' or coalesce(NEW.incluye_preventivo, false))
     and NEW.kilometraje_al_mantenimiento is not null then

    select kilometraje into v_odo from sgc.vehiculos where id = NEW.vehiculo_id;

    -- Y9 — solo cuando el km del mantenimiento es ≤ odómetro (coherente).
    if NEW.kilometraje_al_mantenimiento::int <= coalesce(v_odo, NEW.kilometraje_al_mantenimiento::int) then
      -- X5 — tomar el más reciente (mayor km); no pisar con retroactivos menores.
      update sgc.vehiculos
         set km_ultimo_mantenimiento = greatest(coalesce(km_ultimo_mantenimiento, 0), NEW.kilometraje_al_mantenimiento::int),
             updated_at = now()
       where id = NEW.vehiculo_id
         and coalesce(km_ultimo_mantenimiento, 0) < NEW.kilometraje_al_mantenimiento::int;

      -- X2 — auto-resolver los avisos de mantenimiento pendientes del vehículo.
      update sgc.avisos_flota
         set estado='resuelto_auto', resuelto_at=now(),
             resuelto_nota=coalesce(resuelto_nota, 'Mantenimiento preventivo registrado a '||NEW.kilometraje_al_mantenimiento||' km')
       where vehiculo_id = NEW.vehiculo_id and estado='pendiente'
         and tipo in ('mantenimiento_vencido','pre_cita');
    end if;
  end if;
  return NEW;
end;
$function$;

notify pgrst, 'reload schema';
commit;
