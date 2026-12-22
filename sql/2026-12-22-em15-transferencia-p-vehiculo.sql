-- EM-H12 / EM15: aceptar_transferencia_conduce acepta p_vehiculo_id (la app 2.85.0 ya lo manda) y
-- conduce_asegurar_ruta lo usa primero. Versión nueva + se borra la vieja (nunca dos versiones).
-- Llamadas viejas (3 args / 1 arg) siguen resolviendo por los defaults.

drop function if exists sgc.conduce_asegurar_ruta(uuid);
drop function if exists sgc.aceptar_transferencia_conduce(uuid, text, text);

CREATE OR REPLACE FUNCTION sgc.conduce_asegurar_ruta(p_salida_id uuid, p_vehiculo_id uuid default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_s sgc.salidas_inventario%rowtype;
  v_cond_id uuid; v_cond_usuario uuid; v_veh uuid;
  v_ruta uuid; v_origen text; v_destino text;
  v_orden int; v_parada uuid; v_desc text;
begin
  select * into v_s from sgc.salidas_inventario where id = p_salida_id for update;
  if not found then raise exception 'Conduce no encontrado.'; end if;

  -- Sin chofer no hay ruta que asegurar (no-op). Idempotente: si ya tiene ruta,
  -- se devuelve la existente sin crear otra (protege de reintentos del outbox).
  if v_s.conductor_id is null then return v_s.ruta_id; end if;
  if v_s.ruta_id is not null then return v_s.ruta_id; end if;

  v_cond_id := v_s.conductor_id;
  select usuario_id into v_cond_usuario from sgc.conductores where id = v_cond_id;

  -- EL-H1 — vehículo del conduce o, si no tiene, el que el chofer tiene asignado ahora.
  -- EM-H12 — el vehículo que elige quien acepta manda; luego el del conduce; luego la asignación activa.
  if p_vehiculo_id is not null and not exists (select 1 from sgc.vehiculos where id = p_vehiculo_id) then
    raise exception 'Vehículo no válido.' using errcode = 'P0001';
  end if;
  v_veh := coalesce(p_vehiculo_id, v_s.vehiculo_id,
                    (select va.vehiculo_id from sgc.vehiculo_asignaciones va
                      where va.conductor_id = v_cond_id and va.activa and va.vehiculo_id is not null
                      order by va.desde desc limit 1));

  -- Origen/destino por coalesce (mismo patrón que planificar_solicitud_con_ruta).
  v_origen  := coalesce((select nombre from sgc.bodegas where id = v_s.bodega_id), 'Origen');
  v_destino := coalesce(nullif(v_s.destino_texto, ''),
                        (select nombre from sgc.bodegas   where id = v_s.destino_almacen_id),
                        (select nombre from sgc.proyectos where id = v_s.proyecto_id),
                        'Destino');

  -- Descripción de la parada armada con los renglones (el "4 PINO DE MADERA").
  select string_agg(x.linea, ', ') into v_desc from (
    select trim(coalesce(ds.cantidad::text || ' ', '') || a.nombre) as linea
      from sgc.detalle_salidas ds join sgc.articulos a on a.id = ds.articulo_id
     where ds.salida_id = p_salida_id
    union all
    select trim(coalesce(il.cantidad::text || ' ', '') || il.nombre)
      from sgc.salida_items_libres il
     where il.salida_id = p_salida_id and il.declinado_at is null
  ) x;

  -- Reutiliza la ruta en curso del día del chofer; si no hay, crea una derivada.
  select id into v_ruta from sgc.rutas
   where conductor_id = v_cond_id and estado = 'en_curso' and fecha = current_date
   order by iniciada_at desc nulls last limit 1;

  if v_ruta is null then
    if v_veh is null then
      raise exception 'sin_vehiculo: Elige el vehículo con el que vas a llevarlo.' using errcode = 'P0001';
    end if;
    insert into sgc.rutas (vehiculo_id, conductor_id, origen, destino, destino_proyecto_id,
                           fecha, tipo, estado, creado_por, es_prueba, derivada_de_conduce, notas)
    values (v_veh, v_cond_id, v_origen, v_destino, v_s.proyecto_id,
            coalesce(v_s.fecha, current_date), 'material', 'planificada', auth.uid(),
            coalesce(v_s.es_prueba, false), true,
            'Ruta derivada del conduce CND-' || upper(left(p_salida_id::text, 8)))
    returning id into v_ruta;
  end if;

  select coalesce(max(orden), 0) + 1 into v_orden from sgc.ruta_paradas where ruta_id = v_ruta;
  insert into sgc.ruta_paradas (ruta_id, orden, ubicacion, proyecto_id, estado, notas)
  values (v_ruta, v_orden, v_destino, v_s.proyecto_id, 'pendiente', v_desc)
  returning id into v_parada;

  update sgc.salidas_inventario
     set ruta_id = v_ruta, ruta_parada_id = v_parada,
         vehiculo_id = coalesce(vehiculo_id, v_veh)
   where id = p_salida_id;

  -- Avisar al chofer (como ya hace la solicitud de movimiento).
  if v_cond_usuario is not null and v_cond_usuario <> coalesce(auth.uid(), '00000000-0000-0000-0000-000000000000'::uuid) then
    perform sgc.notificar(v_cond_usuario, 'transporte', 'Nueva ruta asignada',
      format('Conduce %s: %s → %s.', 'CND-' || upper(left(p_salida_id::text, 8)), v_origen, v_destino),
      '/flota/rutas');
  end if;

  return v_ruta;
end;
$function$;

CREATE OR REPLACE FUNCTION sgc.aceptar_transferencia_conduce(p_transferencia_id uuid, p_foto_path text, p_firma_path text, p_vehiculo_id uuid default null)
 RETURNS uuid
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path TO 'sgc', 'pg_temp'
AS $function$
declare
  v_uid uuid := auth.uid();
  v_t sgc.conduce_transferencias%rowtype;
  v_salida sgc.salidas_inventario%rowtype;
  v_soy_destino boolean; v_ofrecio uuid; v_a_nombre text;
  v_receptor_usuario uuid; v_codigo text;
begin
  if v_uid is null then raise exception 'No autenticado'; end if;
  select * into v_t from sgc.conduce_transferencias where id = p_transferencia_id for update;
  if not found then raise exception 'Transferencia no encontrada'; end if;
  if v_t.estado <> 'ofrecida' then
    if v_t.estado = 'aceptada' and v_t.aceptada_por = v_uid then return v_t.id; end if; -- idempotente
    raise exception 'Esta transferencia ya fue resuelta';
  end if;

  v_soy_destino := exists (select 1 from sgc.conductores c
                           where c.id = v_t.a_conductor_id and c.usuario_id = v_uid);
  if not v_soy_destino then raise exception 'Solo el chofer destino puede aceptar la transferencia'; end if;

  if nullif(trim(coalesce(p_foto_path,'')),'') is null then
    raise exception 'La foto de recepción es obligatoria para aceptar la transferencia';
  end if;
  if nullif(trim(coalesce(p_firma_path,'')),'') is null then
    raise exception 'La firma del receptor es obligatoria para aceptar la transferencia';
  end if;

  select * into v_salida from sgc.salidas_inventario where id = v_t.salida_id for update;

  update sgc.conduce_transferencias
     set estado = 'aceptada', aceptada_por = v_uid, foto_path = p_foto_path,
         firma_path = p_firma_path, resuelta_en = now()
   where id = p_transferencia_id;

  perform set_config('sgc.portador_ok', 'on', true);
  update sgc.salidas_inventario set conductor_id = v_t.a_conductor_id where id = v_t.salida_id;

  -- BH3 — si había ruta, se reasigna; si NO había, se crea (conduce_asegurar_ruta).
  if v_salida.ruta_id is not null then
    update sgc.rutas set conductor_id = v_t.a_conductor_id, updated_at = now()
     where id = v_salida.ruta_id;
  else
    perform sgc.conduce_asegurar_ruta(v_t.salida_id, p_vehiculo_id);
  end if;

  v_codigo := 'CND-' || upper(left(v_t.salida_id::text, 8));
  select nombre into v_a_nombre from sgc.usuarios where id = v_uid;

  v_ofrecio := coalesce(v_t.ofrecida_por,
                        (select usuario_id from sgc.conductores where id = v_t.de_conductor_id));
  if v_ofrecio is not null and v_ofrecio <> v_uid then
    perform sgc.notificar(v_ofrecio, 'transporte',
      'Transferencia de conduce aceptada',
      format('%s aceptó la responsabilidad del conduce %s. Ya no está en tu bandeja.',
             coalesce(v_a_nombre,'El chofer'), v_codigo),
      '/transporte/conduces');
  end if;

  select usuario_id into v_receptor_usuario from sgc.conductores where id = v_t.a_conductor_id;
  if v_receptor_usuario is not null and v_receptor_usuario <> v_ofrecio then
    perform sgc.notificar(v_receptor_usuario, 'transporte',
      'Conduce a tu cargo',
      format('Aceptaste el conduce %s. Ya está en tu Pendiente entrega.', v_codigo),
      '/transporte/conduces');
  end if;

  return v_t.id;
end;
$function$;

revoke all on function sgc.conduce_asegurar_ruta(uuid, uuid) from public, anon;
grant execute on function sgc.conduce_asegurar_ruta(uuid, uuid) to authenticated, service_role;
revoke all on function sgc.aceptar_transferencia_conduce(uuid, text, text, uuid) from public, anon;
grant execute on function sgc.aceptar_transferencia_conduce(uuid, text, text, uuid) to authenticated, service_role;
