-- EN2 (RP-00071) — aviso proporcional al intervalo y «próximo mantenimiento a los X km/h».
-- Aditiva. Generada desde las definiciones vivas (dev = prod, 28-dic-2026).
begin;

-- Aviso de mantenimiento: 20 % del intervalo, con piso (100 km / 5 h) y tope configurable.
create or replace function sgc.mant_umbral_aviso(p_intervalo integer, p_medida text)
 returns numeric language sql stable security definer set search_path to 'sgc', 'pg_temp'
as $function$
  select case when coalesce(p_medida, 'km') = 'horas'
    then least(coalesce((select valor from sgc.flota_config where clave = 'umbral_precita_horas'), 25),
               greatest(5, 0.2 * coalesce(p_intervalo, 250)))
    else least(coalesce((select valor from sgc.flota_config where clave = 'umbral_precita_km'), 500),
               greatest(100, 0.2 * coalesce(p_intervalo, 5000)))
  end;
$function$;
revoke all on function sgc.mant_umbral_aviso(integer, text) from public, anon;
grant execute on function sgc.mant_umbral_aviso(integer, text) to authenticated, service_role;

-- Objetivo que anota el taller («próximo a los X»). Vacío = intervalo, como siempre.
alter table sgc.mantenimientos add column if not exists proximo_km integer;
alter table sgc.mantenimientos add column if not exists proximo_horas integer;
alter table sgc.vehiculos add column if not exists proximo_mantenimiento_objetivo integer;

alter table sgc.mantenimientos drop constraint if exists mantenimientos_proximo_km_check;
alter table sgc.mantenimientos add constraint mantenimientos_proximo_km_check
  check (proximo_km is null or proximo_km > coalesce(kilometraje_al_mantenimiento, 0));
alter table sgc.mantenimientos drop constraint if exists mantenimientos_proximo_horas_check;
alter table sgc.mantenimientos add constraint mantenimientos_proximo_horas_check
  check (proximo_horas is null or proximo_horas > coalesce(kilometraje_al_mantenimiento, 0));

-- El objetivo pertenece a UN ciclo: si el último mantenimiento cambia (web, importador, trigger), se limpia.
create or replace function sgc.tg_vehiculo_limpiar_objetivo()
 returns trigger language plpgsql set search_path to 'sgc', 'pg_temp'
as $function$
begin
  if NEW.km_ultimo_mantenimiento is distinct from OLD.km_ultimo_mantenimiento
     and NEW.proximo_mantenimiento_objetivo is not distinct from OLD.proximo_mantenimiento_objetivo then
    NEW.proximo_mantenimiento_objetivo := null;
  end if;
  return NEW;
end $function$;
drop trigger if exists trg_vehiculo_limpiar_objetivo on sgc.vehiculos;
create trigger trg_vehiculo_limpiar_objetivo before update of km_ultimo_mantenimiento on sgc.vehiculos
  for each row execute function sgc.tg_vehiculo_limpiar_objetivo();

CREATE OR REPLACE FUNCTION sgc.tg_mant_km_ultimo()
 RETURNS trigger
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_odo int; v_placa text; v_uid uuid; v_obj int; v_medida text;
begin
  if NEW.estado = 'completado'
     and (NEW.tipo = 'preventivo' or coalesce(NEW.incluye_preventivo, false))
     and NEW.kilometraje_al_mantenimiento is not null then

    select kilometraje, coalesce(medida_uso, 'km') into v_odo, v_medida from sgc.vehiculos where id = NEW.vehiculo_id;

    -- Y9 — solo cuando el km del mantenimiento es ≤ odómetro (coherente).
    if NEW.kilometraje_al_mantenimiento::int <= coalesce(v_odo, NEW.kilometraje_al_mantenimiento::int) then
      -- X5 — tomar el más reciente (mayor km); no pisar con retroactivos menores.
      update sgc.vehiculos
         set km_ultimo_mantenimiento = greatest(coalesce(km_ultimo_mantenimiento, 0), NEW.kilometraje_al_mantenimiento::int),
             updated_at = now()
       where id = NEW.vehiculo_id
         and coalesce(km_ultimo_mantenimiento, 0) < NEW.kilometraje_al_mantenimiento::int;

      -- EN2 — objetivo del ciclo vigente (solo si este registro ES el ciclo vigente).
      v_obj := case when v_medida = 'horas' then NEW.proximo_horas else NEW.proximo_km end;
      update sgc.vehiculos
         set proximo_mantenimiento_objetivo = v_obj, updated_at = now()
       where id = NEW.vehiculo_id
         and km_ultimo_mantenimiento = NEW.kilometraje_al_mantenimiento::int
         and (v_obj is not null
              or (TG_OP = 'UPDATE' and coalesce(OLD.proximo_km, OLD.proximo_horas) is not null));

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

drop trigger if exists trg_mant_km_ultimo on sgc.mantenimientos;
create trigger trg_mant_km_ultimo
  after insert or update of estado, kilometraje_al_mantenimiento, tipo, incluye_preventivo, proximo_km, proximo_horas
  on sgc.mantenimientos for each row execute function sgc.tg_mant_km_ultimo();

drop function if exists sgc.completar_mantenimiento(uuid, integer);
CREATE OR REPLACE FUNCTION sgc.completar_mantenimiento(p_id uuid, p_km integer DEFAULT NULL::integer, p_proximo integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare v_veh uuid; v_km int; v_preventivo boolean; v_medida text;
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

  if p_proximo is not null and p_proximo <= coalesce(v_km, 0) then
    raise exception 'El próximo mantenimiento debe ser mayor que el kilometraje (u horas) de este.' using errcode = '22023';
  end if;
  select coalesce(medida_uso, 'km') into v_medida from sgc.vehiculos where id = v_veh;

  -- P7 — el km del mantenimiento avanza el odómetro real (no retrocede) ANTES de
  -- completar, para que trg_mant_km_ultimo vea el odómetro ya avanzado.
  if v_km is not null then
    perform sgc.avanzar_odometro(v_veh, v_km);
  end if;

  -- Al pasar a 'completado' el trigger trg_mant_km_ultimo actualiza el ciclo
  -- (solo si es preventivo/incluye_preventivo y km ≤ odómetro) y auto-resuelve avisos.
  update sgc.mantenimientos
     set estado = 'completado',
         kilometraje_al_mantenimiento = coalesce(p_km, kilometraje_al_mantenimiento),
         proximo_km = case when v_medida = 'horas' then proximo_km else coalesce(p_proximo, proximo_km) end,
         proximo_horas = case when v_medida = 'horas' then coalesce(p_proximo, proximo_horas) else proximo_horas end
   where id = p_id;
end;
$function$;
revoke all on function sgc.completar_mantenimiento(uuid, integer, integer) from public, anon;
grant execute on function sgc.completar_mantenimiento(uuid, integer, integer) to authenticated, service_role;

drop function if exists sgc.completar_mantenimiento_app(uuid, integer, numeric, text, text, jsonb);
CREATE OR REPLACE FUNCTION sgc.completar_mantenimiento_app(p_id uuid, p_km integer DEFAULT NULL::integer, p_costo numeric DEFAULT NULL::numeric, p_proveedor text DEFAULT NULL::text, p_notas text DEFAULT NULL::text, p_fotos jsonb DEFAULT '[]'::jsonb, p_proximo integer DEFAULT NULL::integer)
 RETURNS void
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_veh uuid; v_estado text; v_km int; v_creado uuid; v_resp uuid; v_nuevas text[]; v_medida text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;

  select m.vehiculo_id, m.estado, coalesce(p_km, m.kilometraje_al_mantenimiento),
         m.creado_por, v.responsable_id
    into v_veh, v_estado, v_km, v_creado, v_resp
  from sgc.mantenimientos m
  join sgc.vehiculos v on v.id = m.vehiculo_id
  where m.id = p_id;
  if v_veh is null then raise exception 'Mantenimiento no encontrado'; end if;

  if not (sgc.is_admin() or sgc.tiene_modulo('flota') or v_creado = v_uid or v_resp = v_uid) then
    raise exception 'No autorizado para cerrar este mantenimiento';
  end if;

  if v_estado = 'completado' then return; end if;  -- idempotente

  if p_proximo is not null and p_proximo <= coalesce(v_km, 0) then
    raise exception 'El próximo mantenimiento debe ser mayor que el kilometraje (u horas) de este.' using errcode = '22023';
  end if;
  select coalesce(medida_uso, 'km') into v_medida from sgc.vehiculos where id = v_veh;

  select array_agg(f->>'storage_path') into v_nuevas
  from jsonb_array_elements(coalesce(p_fotos, '[]'::jsonb)) f
  where nullif(f->>'storage_path','') is not null;

  if v_km is not null then perform sgc.avanzar_odometro(v_veh, v_km); end if;

  update sgc.mantenimientos
     set estado = 'completado',
         kilometraje_al_mantenimiento = coalesce(p_km, kilometraje_al_mantenimiento),
         costo = coalesce(p_costo, costo),
         proveedor = coalesce(nullif(p_proveedor, ''), proveedor),
         notas = coalesce(nullif(p_notas, ''), notas),
         fotos = case when v_nuevas is not null then coalesce(fotos, '{}') || v_nuevas else fotos end,
         proximo_km = case when v_medida = 'horas' then proximo_km else coalesce(p_proximo, proximo_km) end,
         proximo_horas = case when v_medida = 'horas' then coalesce(p_proximo, proximo_horas) else proximo_horas end
   where id = p_id;
end;
$function$;
revoke all on function sgc.completar_mantenimiento_app(uuid, integer, numeric, text, text, jsonb, integer) from public, anon;
grant execute on function sgc.completar_mantenimiento_app(uuid, integer, numeric, text, text, jsonb, integer) to authenticated, service_role;

drop function if exists sgc.crear_mantenimiento_app(uuid, uuid, text, text, date, numeric, jsonb, timestamptz, boolean, uuid, numeric, text, text, uuid);
CREATE OR REPLACE FUNCTION sgc.crear_mantenimiento_app(p_id uuid, p_vehiculo_id uuid, p_tipo text, p_descripcion text, p_fecha date, p_km numeric, p_fotos jsonb, p_capturado_en timestamp with time zone, p_incluye_preventivo boolean DEFAULT false, p_accidente_id uuid DEFAULT NULL::uuid, p_costo numeric DEFAULT NULL::numeric, p_proveedor text DEFAULT NULL::text, p_notas text DEFAULT NULL::text, p_proveedor_id uuid DEFAULT NULL::uuid, p_proximo integer DEFAULT NULL::integer)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_tipo text; v_elevado boolean; v_en_uso boolean; v_resp boolean;
  v_veh_nombre text; v_yo text; v_r record; v_prov text; v_medida text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  v_elevado := sgc.is_admin() or sgc.tiene_modulo('flota');

  if exists (select 1 from sgc.mantenimientos where id = p_id) then
    return p_id;  -- idempotente
  end if;
  if not exists (select 1 from sgc.vehiculos where id = p_vehiculo_id and coalesce(activo, true)) then
    raise exception 'Vehículo no encontrado o inactivo';
  end if;

  -- AL7: un no-elevado solo registra sobre su vehículo EN USO (AK20) o del que es
  -- responsable actual (bridge vehiculos.responsable_id).
  if not v_elevado then
    v_en_uso := exists (select 1 from sgc.vehiculo_usos vu
                        where vu.vehiculo_id = p_vehiculo_id and vu.usuario_id = v_uid and vu.fin_at is null);
    v_resp   := exists (select 1 from sgc.vehiculos v
                        where v.id = p_vehiculo_id and v.responsable_id = v_uid);
    if not (v_en_uso or v_resp) then
      raise exception 'Solo puedes registrar mantenimientos del vehículo que tienes en uso.';
    end if;
  end if;

  v_tipo := lower(coalesce(nullif(p_tipo,''),'preventivo'));
  if v_tipo not in ('preventivo','falla','accidente_dano','cambio_pieza','engrase',
                    'hidraulico','reparacion','tintado','bombillo','neumatico',
                    'bateria','lavado','otros') then
    v_tipo := 'otros';
  end if;

  if p_proximo is not null and p_proximo <= coalesce(p_km, 0) then
    raise exception 'El próximo mantenimiento debe ser mayor que el kilometraje (u horas) de este.' using errcode = '22023';
  end if;
  select coalesce(medida_uso, 'km') into v_medida from sgc.vehiculos where id = p_vehiculo_id;

  -- CH2 — nombre del proveedor: el escrito, o el del maestro si vino proveedor_id.
  v_prov := nullif(p_proveedor,'');
  if v_prov is null and p_proveedor_id is not null then
    select nombre into v_prov from sgc.proveedores where id = p_proveedor_id;
  end if;

  insert into sgc.mantenimientos (id, vehiculo_id, tipo, descripcion, fecha,
    kilometraje_al_mantenimiento, estado, fotos, incluye_preventivo, accidente_id,
    costo, proveedor, proveedor_id, notas, creado_por, proximo_km, proximo_horas)
  values (
    p_id, p_vehiculo_id, v_tipo, p_descripcion,
    coalesce(p_fecha, current_date), p_km, 'pendiente',
    coalesce((select array_agg(f->>'storage_path') from jsonb_array_elements(coalesce(p_fotos,'[]'::jsonb)) f
              where nullif(f->>'storage_path','') is not null), '{}'),
    coalesce(p_incluye_preventivo, false), p_accidente_id,
    p_costo, v_prov, p_proveedor_id, nullif(p_notas,''), v_uid,
    case when v_medida = 'horas' then null else p_proximo end,
    case when v_medida = 'horas' then p_proximo else null end
  );

  perform sgc.avanzar_odometro(p_vehiculo_id, p_km);

  -- AL7: aviso al jefe de flota cuando lo registra un chofer (no elevado).
  if not v_elevado then
    select nombre into v_veh_nombre from sgc.vehiculos where id = p_vehiculo_id;
    select nombre into v_yo from sgc.usuarios where id = v_uid;
    for v_r in
      select distinct ur.usuario_id
        from sgc.usuarios_roles ur join sgc.roles r on r.id = ur.rol_id
        where r.codigo in (select unnest(sgc.param_csv('mantenimiento_aviso_roles','jefe_flota,logistica,admin')))
          and ur.usuario_id is distinct from v_uid
    loop
      perform sgc.notificar(v_r.usuario_id, 'flota',
        'Mantenimiento registrado por un chofer',
        format('%s registró un mantenimiento (%s) del vehículo %s.',
               coalesce(v_yo,'Un chofer'), v_tipo, coalesce(v_veh_nombre,'—')),
        '/flota/mantenimientos');
    end loop;
  end if;

  return p_id;
end;
$function$;
revoke all on function sgc.crear_mantenimiento_app(uuid, uuid, text, text, date, numeric, jsonb, timestamptz, boolean, uuid, numeric, text, text, uuid, integer) from public, anon;
grant execute on function sgc.crear_mantenimiento_app(uuid, uuid, text, text, date, numeric, jsonb, timestamptz, boolean, uuid, numeric, text, text, uuid, integer) to authenticated, service_role;

CREATE OR REPLACE FUNCTION sgc.registrar_checklist_vehiculo(p_id uuid, p_plantilla_id uuid, p_vehiculo_id uuid, p_conductor_id uuid, p_tipo text, p_fecha date, p_datos jsonb, p_kilometraje numeric, p_respuestas jsonb, p_fotos jsonb, p_firma_path text, p_observaciones text, p_capturado_en timestamp with time zone, p_nivel_combustible text DEFAULT NULL::text)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_uid       uuid := auth.uid();
  v_criticos  boolean := false;
  v_hay_no    boolean := false;
  v_resultado text;
  v_km        int;
  v_km_ult    int;
  v_intervalo int;
  v_proximo   int;
  v_faltan    int;
  v_alerta_mant text := 'ok';
  v_objetivo  int;                 -- EN2 — «próximo a los X» del ciclo vigente
  v_umbral_pre numeric;
  v_lic_venc  date;
  v_mat_venc  date;
  v_seg_venc  date;
  v_placa     text;
  v_cond_nom  text;
  v_es_prueba boolean := false;   -- W7 — suprimir avisos de vehículos test
  v_medida    text := 'km';       -- AA18.3
  v_uni       text := 'km';       -- AA18.3 — etiqueta de unidad en los mensajes
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  if not (sgc.tiene_modulo('flota') or sgc.is_admin()
          or exists (select 1 from sgc.conductores c where c.usuario_id = v_uid)) then
    raise exception 'Tu usuario no tiene el módulo Flota';
  end if;

  if exists (select 1 from sgc.checklists_vehiculo where id = p_id) then
    return p_id;
  end if;

  if not exists (select 1 from sgc.vehiculos where id = p_vehiculo_id and coalesce(activo, true)) then
    raise exception 'Vehículo no encontrado o inactivo';
  end if;

  select placa, vencimiento_matricula, vencimiento_seguro, km_ultimo_mantenimiento,
         case when coalesce(medida_uso,'km') = 'horas'
              then coalesce(intervalo_mantenimiento_horas, 250)
              else coalesce(intervalo_mantenimiento_km, 5000) end,
         coalesce(es_prueba, false), coalesce(medida_uso, 'km'), proximo_mantenimiento_objetivo
    into v_placa, v_mat_venc, v_seg_venc, v_km_ult, v_intervalo, v_es_prueba, v_medida, v_objetivo
    from sgc.vehiculos where id = p_vehiculo_id;
  v_uni := case when v_medida = 'horas' then 'h' else 'km' end;

  if v_mat_venc is not null and v_mat_venc < current_date then
    raise exception 'La matrícula del vehículo (%) está vencida (venció %). No puede salir.', v_placa, v_mat_venc;
  end if;
  if v_seg_venc is not null and v_seg_venc < current_date then
    raise exception 'El seguro del vehículo (%) está vencido (venció %). No puede salir.', v_placa, v_seg_venc;
  end if;

  if p_conductor_id is not null then
    select licencia_vencimiento, nombre into v_lic_venc, v_cond_nom
      from sgc.conductores where id = p_conductor_id;
    if v_lic_venc is not null and v_lic_venc < current_date then
      raise exception 'La licencia del conductor % está vencida (venció %). Contacta a RRHH.', coalesce(v_cond_nom,''), v_lic_venc;
    end if;
  end if;

  select
      coalesce(bool_or((r->>'es_critico')::boolean and lower(r->>'respuesta') = 'no'), false),
      coalesce(bool_or(lower(r->>'respuesta') = 'no'), false)
    into v_criticos, v_hay_no
    from jsonb_array_elements(coalesce(p_respuestas, '[]'::jsonb)) r;

  v_resultado := case when v_criticos then 'bloqueado'
                      when v_hay_no  then 'con_hallazgos'
                      else 'aprobado' end;

  v_km := floor(coalesce(p_kilometraje, 0))::int;
  if v_km_ult is not null and v_km > 0 then
    v_proximo := coalesce(v_objetivo, v_km_ult + coalesce(v_intervalo, 5000));
    v_faltan  := v_proximo - v_km;
    -- EN2 — umbral proporcional al intervalo (única fuente: mant_umbral_aviso).
    v_umbral_pre := sgc.mant_umbral_aviso(v_intervalo, v_medida);
    v_alerta_mant := case when v_faltan <= 0 then 'vencido'
                          when v_faltan <= v_umbral_pre then 'pre_cita'
                          else 'ok' end;
  else
    v_faltan := null;
    v_alerta_mant := 'ok';
  end if;

  insert into sgc.checklists_vehiculo (
    id, plantilla_id, vehiculo_id, conductor_id, tipo, fecha, datos, kilometraje,
    firma_path, observaciones, tiene_criticos, creado_por, capturado_en,
    nivel_combustible, resultado, km_faltan_mantenimiento, alerta_mantenimiento
  ) values (
    p_id, p_plantilla_id, p_vehiculo_id, p_conductor_id, coalesce(p_tipo,'pre_uso'),
    coalesce(p_fecha, current_date), coalesce(p_datos, '{}'::jsonb), p_kilometraje,
    p_firma_path, p_observaciones, v_criticos, v_uid, coalesce(p_capturado_en, now()),
    nullif(p_nivel_combustible,''), v_resultado, v_faltan, v_alerta_mant
  );

  insert into sgc.checklist_vehiculo_respuestas (checklist_id, etiqueta, seccion, es_critico, respuesta, comentario, orden, foto_path, audio_path)
  select p_id, r->>'etiqueta', r->>'seccion',
         coalesce((r->>'es_critico')::boolean, false),
         coalesce(lower(r->>'respuesta'), 'na'),
         r->>'comentario',
         coalesce((r->>'orden')::int, 0), r->>'foto_path', r->>'audio_path'
  from jsonb_array_elements(coalesce(p_respuestas, '[]'::jsonb)) r;

  insert into sgc.checklist_vehiculo_fotos (checklist_id, storage_path, slot)
  select p_id, f->>'storage_path', f->>'slot'
  from jsonb_array_elements(coalesce(p_fotos, '[]'::jsonb)) f
  where nullif(f->>'storage_path','') is not null;

  perform sgc.avanzar_odometro(p_vehiculo_id, p_kilometraje);

  -- Avisos + notificaciones — SUPRIMIDOS para vehículos de prueba (W7).
  if not v_es_prueba then
    if v_resultado = 'bloqueado' then
      insert into sgc.avisos_flota (tipo, vehiculo_id, conductor_id, referencia_id, mensaje, severidad)
      values ('bloqueo_critico', p_vehiculo_id, p_conductor_id, p_id,
        format('Vehículo %s BLOQUEADO en pre-uso: ítem(s) crítico(s) en NO. Fuera de servicio hasta corrección.', coalesce(v_placa,'')), 'alta');
      perform sgc.notificar_modulo('flota', 'error',
        'Vehículo bloqueado en pre-uso',
        format('%s no puede salir: falló un ítem crítico del checklist.', coalesce(v_placa,'Un vehículo')),
        '/flota/checklists?id=' || p_id);
    elsif v_resultado = 'con_hallazgos' then
      insert into sgc.avisos_flota (tipo, vehiculo_id, conductor_id, referencia_id, mensaje, severidad)
      values ('hallazgos', p_vehiculo_id, p_conductor_id, p_id,
        format('Vehículo %s con hallazgos no críticos en pre-uso. Requiere corrección.', coalesce(v_placa,'')), 'media');
      perform sgc.notificar_modulo('flota', 'warning',
        'Pre-uso con hallazgos',
        format('%s salió con hallazgos no críticos. Coordinar corrección.', coalesce(v_placa,'Un vehículo')),
        '/flota/checklists?id=' || p_id);
    end if;

    if v_alerta_mant = 'vencido' then
      insert into sgc.avisos_flota (tipo, vehiculo_id, conductor_id, referencia_id, mensaje, severidad)
      values ('mantenimiento_vencido', p_vehiculo_id, p_conductor_id, p_id,
        format('Mantenimiento VENCIDO en %s: pasado con %s %s.', coalesce(v_placa,''), abs(v_faltan), v_uni), 'alta');
      perform sgc.notificar_modulo('flota', 'warning',
        'Mantenimiento vencido',
        format('%s superó su intervalo de mantenimiento.', coalesce(v_placa,'Un vehículo')),
        '/flota/mantenimientos?vehiculo=' || p_vehiculo_id);
    elsif v_alerta_mant = 'pre_cita' then
      insert into sgc.avisos_flota (tipo, vehiculo_id, conductor_id, referencia_id, mensaje, severidad)
      values ('pre_cita', p_vehiculo_id, p_conductor_id, p_id,
        format('Agendar PRE-CITA de mantenimiento para %s (faltan %s %s).', coalesce(v_placa,''), v_faltan, v_uni), 'media');
      perform sgc.notificar_modulo('flota', 'info',
        'Agendar pre-cita de mantenimiento',
        format('A %s le faltan %s %s para el mantenimiento.', coalesce(v_placa,'un vehículo'), v_faltan, v_uni),
        '/flota/mantenimientos?vehiculo=' || p_vehiculo_id);
    end if;
  end if;

  return p_id;
end;
$function$;

CREATE OR REPLACE FUNCTION sgc.asignarme_vehiculo(p_vehiculo_id uuid, p_client_uuid uuid DEFAULT NULL::uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_uid       uuid := auth.uid();
  v_asig_id   uuid;
  v_cond_id   uuid;
  v_estado    text;
  v_activo    boolean;
  v_km_ult    int;
  v_intervalo int;
  v_objetivo int;
  v_veh       record;
  v_otro_nom  text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;

  if p_client_uuid is not null then
    select id into v_asig_id from sgc.vehiculo_asignaciones where client_uuid = p_client_uuid;
    if v_asig_id is not null then
      return (select to_jsonb(a) || jsonb_build_object('aceptada', true)
                from sgc.vehiculo_asignaciones a where a.id = v_asig_id);
    end if;
  end if;

  select estado, coalesce(activo, true), km_ultimo_mantenimiento,
         case when coalesce(medida_uso,'km') = 'horas' then coalesce(intervalo_mantenimiento_horas, 250) else coalesce(intervalo_mantenimiento_km, 5000) end,
         proximo_mantenimiento_objetivo
    into v_estado, v_activo, v_km_ult, v_intervalo, v_objetivo
    from sgc.vehiculos where id = p_vehiculo_id;
  if not found then raise exception 'Vehículo no encontrado'; end if;
  if not v_activo or v_estado in ('baja','no_disponible') then
    raise exception 'El vehículo no está disponible (estado: %).', v_estado;
  end if;

  -- AC8 — custodia abierta a nombre de OTRO usuario: no se puede reasignar.
  select u.nombre into v_otro_nom
    from sgc.vehiculo_entregas e join sgc.usuarios u on u.id = e.conductor_usuario_id
   where e.vehiculo_id = p_vehiculo_id and e.tipo = 'recepcion' and e.estado = 'abierta'
     and e.conductor_usuario_id <> v_uid
   limit 1;
  if v_otro_nom is not null then
    raise exception 'El vehículo está asignado a % (entrega sin devolución). Debe devolverse antes de reasignarlo.', v_otro_nom
      using errcode = 'DR409';
  end if;

  -- AC8 — asignación de roster activa a nombre de OTRO usuario.
  select u.nombre into v_otro_nom
    from sgc.vehiculo_asignaciones va join sgc.usuarios u on u.id = va.usuario_id
   where va.vehiculo_id = p_vehiculo_id and va.activa and va.usuario_id <> v_uid
   limit 1;
  if v_otro_nom is not null then
    raise exception 'El vehículo ya está asignado a %.', v_otro_nom using errcode = 'DR409';
  end if;

  select id into v_cond_id from sgc.conductores where usuario_id = v_uid and activo limit 1;

  select id into v_asig_id
    from sgc.vehiculo_asignaciones
   where vehiculo_id = p_vehiculo_id and usuario_id = v_uid and activa
   limit 1;

  if v_asig_id is null then
    insert into sgc.vehiculo_asignaciones (vehiculo_id, usuario_id, conductor_id, origen, client_uuid)
    values (p_vehiculo_id, v_uid, v_cond_id, 'auto', p_client_uuid)
    returning id into v_asig_id;
  end if;

  update sgc.vehiculos set responsable_id = v_uid
   where id = p_vehiculo_id and responsable_id is null;

  select placa, marca, modelo, anio, tipo, kilometraje, vencimiento_matricula, vencimiento_seguro
    into v_veh
    from sgc.vehiculos where id = p_vehiculo_id;

  return jsonb_build_object(
    'aceptada',              true,
    'asignacion_id',         v_asig_id,
    'vehiculo_id',           p_vehiculo_id,
    'conductor_id',          v_cond_id,
    'placa',                 v_veh.placa,
    'marca',                 v_veh.marca,
    'modelo',                v_veh.modelo,
    'anio',                  v_veh.anio,
    'tipo',                  v_veh.tipo,
    'kilometraje',           v_veh.kilometraje,
    'vencimiento_matricula', v_veh.vencimiento_matricula,
    'vencimiento_seguro',    v_veh.vencimiento_seguro,
    'proximo_mantenimiento_km',
        coalesce(v_objetivo, case when v_km_ult is not null then v_km_ult + coalesce(v_intervalo,5000) else null end)
  );
end;
$function$;

CREATE OR REPLACE FUNCTION sgc.alertas_vehiculo(p_vehiculo_id uuid)
 RETURNS jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
  select jsonb_build_object(
    'vehiculo_id', v.id,
    'placa', v.placa,
    'vencimiento_matricula', v.vencimiento_matricula,
    'vencimiento_seguro', v.vencimiento_seguro,
    'kilometraje', v.kilometraje,
    'km_ultimo_mantenimiento', v.km_ultimo_mantenimiento,
    'intervalo_mantenimiento_km', v.intervalo_mantenimiento_km,
    'medida_uso', coalesce(v.medida_uso, 'km'),
    'proximo_mantenimiento_objetivo', v.proximo_mantenimiento_objetivo,
    'km_faltan_mantenimiento', coalesce(v.proximo_mantenimiento_objetivo,
        v.km_ultimo_mantenimiento + case when coalesce(v.medida_uso, 'km') = 'horas'
          then coalesce(v.intervalo_mantenimiento_horas, 250) else coalesce(v.intervalo_mantenimiento_km, 5000) end
      ) - coalesce(v.kilometraje, 0),
    'avisos', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', a.id, 'tipo', a.tipo, 'mensaje', a.mensaje,
        'severidad', a.severidad, 'estado', a.estado, 'created_at', a.created_at
      ) order by a.created_at desc), '[]'::jsonb)
      from sgc.avisos_flota a
      where a.vehiculo_id = v.id and a.estado = 'pendiente'
    ),
    'placas_pp', (
      select coalesce(jsonb_agg(jsonb_build_object(
        'id', pp.id, 'placa_pp', pp.placa_pp,
        'vencimiento', coalesce(pp.fecha_limite, pp.fecha_vencimiento_pp),
        'estado', pp.estado
      ) order by coalesce(pp.fecha_limite, pp.fecha_vencimiento_pp)), '[]'::jsonb)
      from sgc.vehiculo_placas_pp pp
      where pp.vehiculo_id = v.id and coalesce(pp.estado, '') <> 'entregada'
    )
  )
  from sgc.vehiculos v
  where v.id = p_vehiculo_id;
$function$;

CREATE OR REPLACE FUNCTION sgc.listar_mantenimientos(p_vehiculo uuid DEFAULT NULL::uuid, p_limite integer DEFAULT 50, p_cursor_fecha date DEFAULT NULL::date, p_cursor_id uuid DEFAULT NULL::uuid)
 RETURNS SETOF jsonb
 LANGUAGE sql
 STABLE SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
  select jsonb_build_object(
      'id', m.id, 'vehiculo_id', m.vehiculo_id, 'tipo', m.tipo,
      'descripcion', m.descripcion, 'fecha', m.fecha, 'costo', m.costo,
      'kilometraje_al_mantenimiento', m.kilometraje_al_mantenimiento,
      'proveedor', m.proveedor, 'estado', m.estado, 'notas', m.notas,
      'fotos', m.fotos, 'es_prueba', m.es_prueba,
      'incluye_preventivo', m.incluye_preventivo, 'proximo_km', m.proximo_km, 'proximo_horas', m.proximo_horas, 'accidente_id', m.accidente_id,
      'creado_por', m.creado_por, 'created_at', m.created_at,
      'vehiculo', jsonb_build_object('placa', v.placa, 'marca', v.marca, 'modelo', v.modelo),
      'creado_por_usuario', case when u.id is not null then jsonb_build_object('nombre', u.nombre) else null end,
      'adjuntos', coalesce((
          select jsonb_agg(jsonb_build_object(
              'id', a.id, 'path', a.path, 'nombre', a.nombre, 'mime', a.mime, 'tipo_documento', a.tipo_documento
            ) order by a.created_at)
          from sgc.mantenimiento_adjuntos a where a.mantenimiento_id = m.id
        ), '[]'::jsonb)
    )
  from sgc.mantenimientos m
  left join sgc.vehiculos v on v.id = m.vehiculo_id
  left join sgc.usuarios  u on u.id = m.creado_por
  where (case when sgc.es_usuario_demo() then coalesce(m.es_prueba,false)
              else ((not coalesce(m.es_prueba,false)) or sgc.is_admin()) end)
    and ( sgc.puede_ver_vehiculo(m.vehiculo_id, auth.uid())
          or sgc.submodulo_nivel_explicito('flota.mantenimientos') = any(array['ver','operar']) )
    and (p_vehiculo is null or m.vehiculo_id = p_vehiculo)
    and (p_cursor_fecha is null
         or m.fecha < p_cursor_fecha
         or (m.fecha = p_cursor_fecha and m.id < p_cursor_id))
  order by m.fecha desc, m.id desc
  limit greatest(1, least(coalesce(p_limite, 50), 200));
$function$;

create or replace view sgc.v_vehiculo_stats as
 SELECT vehiculo_id,
    placa,
    km_actual,
    combustible_echadas,
    combustible_galones,
    combustible_monto,
    rendimiento_promedio,
    costo_por_km_promedio,
    ultima_echada,
    checklists_total,
    checklists_bloqueos,
    ultimo_checklist,
    mantenimientos_total,
    ultimo_mantenimiento,
    km_ultimo_mantenimiento,
    proximo_mantenimiento_km,
    asignaciones_activas,
    ultima_actividad,
    mantenimiento_por_revisar
   FROM ( SELECT v.id AS vehiculo_id,
            v.placa,
            v.kilometraje AS km_actual,
            COALESCE(fc.n_echadas, (0)::bigint) AS combustible_echadas,
            COALESCE(fc.total_galones, (0)::numeric) AS combustible_galones,
            COALESCE(fc.total_monto, (0)::numeric) AS combustible_monto,
            fc.rendimiento_promedio,
            fc.costo_por_km_promedio,
            fc.ultima_echada,
            COALESCE(ck.n_checklists, (0)::bigint) AS checklists_total,
            COALESCE(ck.n_bloqueos, (0)::bigint) AS checklists_bloqueos,
            ck.ultimo_checklist,
            COALESCE(mt.n_mantenimientos, (0)::bigint) AS mantenimientos_total,
            mt.ultimo_mantenimiento,
            v.km_ultimo_mantenimiento,
                CASE
                    WHEN ((v.proximo_mantenimiento_objetivo IS NOT NULL) AND ((v.kilometraje IS NULL) OR (v.km_ultimo_mantenimiento IS NULL) OR (v.km_ultimo_mantenimiento <= v.kilometraje))) THEN v.proximo_mantenimiento_objetivo
                    WHEN ((v.km_ultimo_mantenimiento IS NOT NULL) AND ((v.kilometraje IS NULL) OR (v.km_ultimo_mantenimiento <= v.kilometraje))) THEN (v.km_ultimo_mantenimiento +
                    CASE
                        WHEN (COALESCE(v.medida_uso, 'km'::text) = 'horas'::text) THEN COALESCE(v.intervalo_mantenimiento_horas, 250)
                        ELSE COALESCE(v.intervalo_mantenimiento_km, 5000)
                    END)
                    ELSE NULL::integer
                END AS proximo_mantenimiento_km,
            COALESCE(asg.n_activas, (0)::bigint) AS asignaciones_activas,
            GREATEST(fc.ultima_echada, ck.ultimo_checklist, mt.ultimo_mantenimiento) AS ultima_actividad,
            ((v.km_ultimo_mantenimiento IS NOT NULL) AND (v.kilometraje IS NOT NULL) AND (v.km_ultimo_mantenimiento > v.kilometraje)) AS mantenimiento_por_revisar
           FROM ((((sgc.vehiculos v
             LEFT JOIN ( SELECT registros_combustible.vehiculo_id,
                    count(*) AS n_echadas,
                    sum(registros_combustible.galones) AS total_galones,
                    sum(registros_combustible.monto) AS total_monto,
                    round(avg(registros_combustible.rendimiento_km_gal), 2) AS rendimiento_promedio,
                    round(avg(registros_combustible.costo_por_km), 2) AS costo_por_km_promedio,
                    max(registros_combustible.fecha) AS ultima_echada
                   FROM sgc.registros_combustible
                  WHERE (registros_combustible.es_prueba = ( SELECT sgc.es_contexto_demo() AS es_contexto_demo))
                  GROUP BY registros_combustible.vehiculo_id) fc ON ((fc.vehiculo_id = v.id)))
             LEFT JOIN ( SELECT checklists_vehiculo.vehiculo_id,
                    count(*) AS n_checklists,
                    count(*) FILTER (WHERE (checklists_vehiculo.resultado = 'bloqueado'::text)) AS n_bloqueos,
                    max(checklists_vehiculo.fecha) AS ultimo_checklist
                   FROM sgc.checklists_vehiculo
                  WHERE (checklists_vehiculo.es_prueba = ( SELECT sgc.es_contexto_demo() AS es_contexto_demo))
                  GROUP BY checklists_vehiculo.vehiculo_id) ck ON ((ck.vehiculo_id = v.id)))
             LEFT JOIN ( SELECT mantenimientos.vehiculo_id,
                    count(*) AS n_mantenimientos,
                    max(mantenimientos.fecha) AS ultimo_mantenimiento
                   FROM sgc.mantenimientos
                  WHERE (mantenimientos.es_prueba = ( SELECT sgc.es_contexto_demo() AS es_contexto_demo))
                  GROUP BY mantenimientos.vehiculo_id) mt ON ((mt.vehiculo_id = v.id)))
             LEFT JOIN ( SELECT vehiculo_asignaciones.vehiculo_id,
                    count(*) AS n_activas
                   FROM sgc.vehiculo_asignaciones
                  WHERE vehiculo_asignaciones.activa
                  GROUP BY vehiculo_asignaciones.vehiculo_id) asg ON ((asg.vehiculo_id = v.id)))
          WHERE (v.es_prueba = ( SELECT sgc.es_contexto_demo() AS es_contexto_demo))) _x
  WHERE (NOT sgc.alquiler_es_externo());

notify pgrst, 'reload schema';
commit;
