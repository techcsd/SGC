-- EG8 — Sincronización y Conciliación con Odoo: lo que no se publica deja de verse como «Pendiente»,
-- «A cancelado en Odoo» se separa de «no validado» y «último intento correcto» deja de salir vacío.
-- Aditiva. Reversa: sql/_reversa/2026-12-07-eg8-sincronizacion-conciliacion.sql.

-- 1) «último intento correcto»: el estado real del outbox es 'completado' (no 'ok'); por eso salía null siempre.
create or replace function sgc.odoo_estado_sincronizacion()
returns jsonb language plpgsql stable security definer set search_path to 'sgc', 'pg_temp'
as $$
begin
  if not (sgc.is_admin() or sgc.es_tecnologia()) then raise exception 'sin_permiso' using errcode = '42501'; end if;
  return jsonb_build_object(
    'ultimo_intento_ok', (select max(finalizado_en) from sgc.odoo_intentos where estado_resultado = 'completado'),
    'intentos_con_error_24h', (select count(*) from sgc.odoo_intentos where estado_resultado in ('error', 'reintento') and reclamado_en > now() - interval '24 hours'),
    'conduces_degradados', (select count(*) from sgc.odoo_conduces_degradados));
end;
$$;

-- 2) Estado «No se publica»: las solicitudes de compra no tienen política de publicación a Odoo (por diseño).
alter table sgc.odoo_eventos drop constraint if exists odoo_eventos_estado_check;
alter table sgc.odoo_eventos add constraint odoo_eventos_estado_check
  check (estado in ('pendiente', 'procesando', 'completado', 'reintento', 'error', 'incierto', 'bloqueado', 'cancelado', 'no_publica'));

update sgc.odoo_eventos set estado = 'no_publica'
 where agregado_tipo = 'solicitud_compra' and estado = 'pendiente' and intentos = 0;

-- El captor de eventos crea las solicitudes de compra ya como 'no_publica' (mismo cuerpo que ED/DS + un CASE).
create or replace function sgc.odoo_v1_capturar_evento_documento()
returns trigger language plpgsql security definer set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_tipo text;
  v_id text := new.id::text;
  v_accion text := case tg_op when 'INSERT' then 'crear' else 'actualizar' end;
  v_instancia_id uuid;
  v_instancias_habilitadas integer;
  v_revision integer;
  v_es_prueba boolean;
  v_payload jsonb;
begin
  if coalesce(current_setting('sgc.odoo_importando', true), 'false') = 'true' then
    return new;
  end if;

  v_tipo := case tg_table_name
    when 'entradas_inventario' then 'entrada_inventario'
    when 'salidas_inventario' then 'salida_inventario'
    when 'retiros_material' then 'retiro_material'
    when 'solicitudes_compra' then 'solicitud_compra'
  end;

  select count(*) into v_instancias_habilitadas from sgc.odoo_instancias where habilitada;
  if v_instancias_habilitadas <> 1 then return new; end if;
  select id into v_instancia_id from sgc.odoo_instancias where habilitada;

  if v_tipo = 'entrada_inventario' then
    select to_jsonb(e) || jsonb_build_object('lineas', coalesce(jsonb_agg(to_jsonb(d)) filter (where d.id is not null), '[]'::jsonb))
      into v_payload
      from sgc.entradas_inventario e left join sgc.detalle_entradas d on d.entrada_id = e.id
      where e.id = new.id group by e.id;
    v_es_prueba := coalesce((v_payload->>'es_prueba')::boolean, false);
  elsif v_tipo = 'salida_inventario' then
    select to_jsonb(s) || jsonb_build_object('lineas', coalesce(jsonb_agg(to_jsonb(d)) filter (where d.id is not null), '[]'::jsonb))
      into v_payload
      from sgc.salidas_inventario s left join sgc.detalle_salidas d on d.salida_id = s.id
      where s.id = new.id group by s.id;
    v_es_prueba := coalesce((v_payload->>'es_prueba')::boolean, false);
  elsif v_tipo = 'retiro_material' then
    select to_jsonb(r) || jsonb_build_object(
        'lineas', coalesce((select jsonb_agg(to_jsonb(i)) from sgc.retiro_material_items i where i.retiro_id = r.id), '[]'::jsonb),
        'fotos', coalesce((select jsonb_agg(to_jsonb(f)) from sgc.retiro_material_fotos f where f.retiro_id = r.id), '[]'::jsonb)
      )
      into v_payload
      from sgc.retiros_material r where r.id = new.id;
    v_es_prueba := coalesce((v_payload->>'es_prueba')::boolean, false);
  elsif v_tipo = 'solicitud_compra' then
    select to_jsonb(sc) || jsonb_build_object('lineas', coalesce(jsonb_agg(to_jsonb(i)) filter (where i.id is not null), '[]'::jsonb))
      into v_payload
      from sgc.solicitudes_compra sc left join sgc.solicitud_compra_items i on i.solicitud_id = sc.id
      where sc.id = new.id group by sc.id;
    v_es_prueba := false;
  end if;

  if v_payload is null then return new; end if;

  select coalesce(max(revision), 0) + 1 into v_revision
    from sgc.odoo_eventos where agregado_tipo = v_tipo and agregado_id = v_id;

  insert into sgc.odoo_eventos (odoo_instancia_id, agregado_tipo, agregado_id, accion, revision, payload, es_prueba, estado)
    values (v_instancia_id, v_tipo, v_id, v_accion, v_revision, v_payload, v_es_prueba,
            case when v_tipo = 'solicitud_compra' then 'no_publica' else 'pendiente' end)
  on conflict (odoo_instancia_id, agregado_tipo, agregado_id, revision) do nothing;

  return new;
end;
$function$;

-- 3) Nuevo tipo de hallazgo: A cancelado en Odoo (conduce activo con el traslado A cancelado).
alter table sgc.odoo_discrepancias drop constraint if exists odoo_discrepancias_tipo_check;
alter table sgc.odoo_discrepancias add constraint odoo_discrepancias_tipo_check
  check (tipo in ('sin_picking_a', 'picking_a_no_validado', 'picking_a_cancelado', 'cantidad_distinta', 'sin_picking_b',
                  'picking_b_no_validado', 'picking_huerfano', 'transito_vencido', 'fuera_de_canal', 'saldo_distinto'));
