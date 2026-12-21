-- EL-H1 — aceptar una transferencia de conduce creaba una ruta SIN vehículo y rompía con
-- 'null value in column "vehiculo_id" of relation "rutas"' (outbox atascado de la app, 18-dic).
-- Causa: sgc.conduce_asegurar_ruta insertaba rutas con salidas_inventario.vehiculo_id aunque fuera null.
-- Ahora: vehículo = el del conduce, o el que el chofer tiene asignado activo (vehiculo_asignaciones);
-- si no hay ninguno, error claro «sin_vehiculo» (no violación de not null). Misma firma (sin sobrecarga).
--   node scripts/apply-migration.mjs sql/2026-12-18-el4-transferencia-vehiculo.sql --env dev
begin;
set local search_path = sgc, public;

create or replace function sgc.conduce_asegurar_ruta(p_salida_id uuid)
 returns uuid
 language plpgsql
 security definer
 set search_path to 'sgc', 'pg_temp'
as $function$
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
  v_veh := coalesce(v_s.vehiculo_id,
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

commit;
