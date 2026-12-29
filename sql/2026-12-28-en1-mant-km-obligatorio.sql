-- EN1 (RP-00068) — completar un preventivo exige km/horas; si una APK vieja lo manda vacío, se avisa al jefe de flota.
-- Aditiva. Generada desde las definiciones vivas (dev = prod, 28-dic-2026).
begin;

CREATE OR REPLACE FUNCTION sgc.completar_mantenimiento(p_id uuid, p_km integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_veh uuid; v_km int; v_preventivo boolean;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  if not (sgc.is_admin() or sgc.tiene_modulo('flota')) then raise exception 'No autorizado'; end if;

  select vehiculo_id, coalesce(p_km, kilometraje_al_mantenimiento),
         (tipo = 'preventivo' or coalesce(incluye_preventivo, false))
    into v_veh, v_km, v_preventivo
  from sgc.mantenimientos where id = p_id;
  if v_veh is null then raise exception 'Mantenimiento no encontrado'; end if;

  -- EN1 — sin km/horas el ciclo del preventivo no avanza: se exige.
  if v_preventivo and v_km is null then
    raise exception 'Escribe el kilometraje (u horas) con que se hizo el mantenimiento.' using errcode = '22023';
  end if;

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
declare v_odo int; v_placa text; v_uid uuid;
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
  elsif NEW.estado = 'completado'
     and (NEW.tipo = 'preventivo' or coalesce(NEW.incluye_preventivo, false))
     and NEW.kilometraje_al_mantenimiento is null
     and not coalesce(NEW.es_prueba, false) then
    -- EN1 — una APK vieja (o una corrección) puede completar sin km: se avisa, no se inventa.
    if TG_OP = 'INSERT' or OLD.estado is distinct from 'completado' then
      select coalesce(nullif(placa, ''), trim(concat_ws(' ', marca, modelo))) into v_placa
        from sgc.vehiculos where id = NEW.vehiculo_id and not coalesce(es_prueba, false);
      if v_placa is not null then
        for v_uid in
          select distinct ur.usuario_id
            from sgc.usuarios_roles ur
            join sgc.roles r on r.id = ur.rol_id and r.codigo = 'jefe_flota'
            join sgc.usuarios u on u.id = ur.usuario_id and u.activo and not coalesce(u.es_prueba, false)
        loop
          perform sgc.notificar(v_uid, 'flota', 'Mantenimiento completado sin kilometraje',
            format('%s: se completó sin km, el ciclo no avanzó.', v_placa),
            '/flota/mantenimientos?id=' || NEW.id);
        end loop;
      end if;
    end if;
  end if;
  return NEW;
end;
$function$;

notify pgrst, 'reload schema';
commit;
