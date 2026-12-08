-- EG5 — Registrar una compra tecnológica YA HECHA a partir de una cotización de la biblioteca:
-- mismos artículos y precios, queda en estado `comprada` (sin aprobación previa), con marca
-- `registro_posterior`, aviso in-app informativo a quien aprueba compras tecnológicas y, para los
-- renglones de EQUIPO, una fila por unidad en Inventario tecnológico (`tec_equipos`, «En stock»).
-- No toca Odoo (se apaga la captura de eventos dentro de la transacción).
-- Aditiva. Reversa: sql/_reversa/2026-12-07-eg5-compra-tec-ya-hecha.sql.

alter table sgc.solicitudes_compra
  add column if not exists registro_posterior boolean not null default false,
  add column if not exists fecha_compra date;

comment on column sgc.solicitudes_compra.registro_posterior is
  'EG5 — true = la compra ya estaba hecha cuando se registró (insignia «Registrada después de comprar»).';

create or replace function sgc.compra_tec_registrar_realizada(
  p_cotizacion_id uuid,
  p_titulo text,
  p_fecha_compra date,
  p_items jsonb,
  p_proyecto_id uuid default null,
  p_notas text default null
) returns uuid
language plpgsql security definer set search_path = sgc, public
as $$
declare
  v_cot sgc.tec_cotizaciones%rowtype;
  v_id uuid;
  v_suma numeric;
  v_subtotal numeric;
  v_itbis numeric;
  v_total numeric;
  v_aprobador uuid;
  v_it jsonb;
  v_idx int := 0;
  v_n int;
  v_k int;
  v_tipo text;
  v_tipo_id uuid;
  v_eq uuid;
  v_equipos int := 0;
  v_titulo text;
begin
  if auth.uid() is null then raise exception 'No autenticado.' using errcode = '42501'; end if;
  if not (sgc.is_admin() or sgc.puede_operar_submodulo('tecnologia.compras')) then
    raise exception 'No autorizado para registrar compras tecnológicas ya realizadas.' using errcode = '42501';
  end if;

  select * into v_cot from sgc.tec_cotizaciones where id = p_cotizacion_id for update;
  if not found then raise exception 'Cotización no encontrada.' using errcode = '22023'; end if;

  -- Idempotencia: una cotización no puede registrarse dos veces como compra ya hecha
  -- (duplicaría los equipos del inventario).
  if exists (
    select 1 from sgc.tec_cotizacion_compras cc
    join sgc.solicitudes_compra s on s.id = cc.solicitud_compra_id
    where cc.cotizacion_id = p_cotizacion_id and (s.registro_posterior or s.estado = 'comprada')
  ) then
    raise exception 'Esta cotización ya tiene una compra registrada.' using errcode = '23505';
  end if;

  if jsonb_typeof(coalesce(p_items, '[]'::jsonb)) <> 'array' or jsonb_array_length(coalesce(p_items, '[]'::jsonb)) = 0 then
    raise exception 'La compra necesita al menos un artículo.' using errcode = '22023';
  end if;
  if exists (
    select 1 from jsonb_array_elements(p_items) i
    where coalesce(btrim(i->>'descripcion'), '') = '' or coalesce(nullif(i->>'cantidad', '')::numeric, 0) <= 0
  ) then
    raise exception 'Cada artículo necesita descripción y una cantidad mayor que cero.' using errcode = '22023';
  end if;

  select coalesce(sum((i->>'cantidad')::numeric * coalesce(nullif(i->>'precio_unitario', '')::numeric, 0)), 0)
    into v_suma from jsonb_array_elements(p_items) i;
  -- Montos: los de la cotización si los tiene (son los reales del documento); si no, ITBIS 18 %.
  if v_cot.total is not null then
    v_total := v_cot.total;
    v_itbis := coalesce(v_cot.itbis, 0);
    v_subtotal := coalesce(v_cot.subtotal, v_total - v_itbis);
  else
    v_subtotal := v_suma;
    v_itbis := round(v_suma * 0.18, 2);
    v_total := v_subtotal + v_itbis;
  end if;

  v_titulo := coalesce(nullif(btrim(p_titulo), ''), v_cot.titulo);

  -- Evita que el outbox de Odoo capture este documento: es un registro posterior, no se publica.
  -- (El trigger de captura es DEFERRED: la marca local se queda hasta el fin de la transacción.)
  perform set_config('sgc.odoo_importando', 'true', true);

  insert into sgc.solicitudes_compra
    (proyecto_id, solicitante_id, estado, notas, categoria, titulo, urgencia, itbis_incluido,
     subtotal, itbis, total, proveedor_tec_id, enviada_at, decidida_por, decidida_at,
     registro_posterior, fecha_compra)
  values
    (p_proyecto_id, auth.uid(), 'comprada', nullif(btrim(p_notas), ''), 'tecnologia', v_titulo, 'normal', false,
     v_subtotal, v_itbis, v_total, v_cot.proveedor_id, now(), auth.uid(), now(),
     true, p_fecha_compra)
  returning id into v_id;

  insert into sgc.solicitud_compra_items (solicitud_id, descripcion, cantidad, proveedor_sugerido, precio_unitario, unidad)
  select v_id, btrim(i->>'descripcion'), (i->>'cantidad')::numeric, v_cot.proveedor,
         nullif(i->>'precio_unitario', '')::numeric, nullif(btrim(i->>'unidad'), '')
  from jsonb_array_elements(p_items) i;

  insert into sgc.tec_cotizacion_compras (cotizacion_id, solicitud_compra_id) values (p_cotizacion_id, v_id)
  on conflict do nothing;
  update sgc.tec_cotizaciones set estado = 'usada', updated_at = now()
   where id = p_cotizacion_id and estado = 'vigente';

  -- Equipos: una fila por unidad en los renglones marcados `es_equipo`. Los servicios no crean equipo.
  for v_it in select value from jsonb_array_elements(p_items) loop
    v_idx := v_idx + 1;
    if coalesce((v_it->>'es_equipo')::boolean, false) then
      v_n := least(ceil((v_it->>'cantidad')::numeric)::int, 200);
      v_tipo := coalesce(nullif(btrim(v_it->>'tipo'), ''), 'otro');
      select id into v_tipo_id from sgc.tec_equipo_tipos where clave = v_tipo and activo;
      if v_tipo_id is null then
        v_tipo := 'otro';
        select id into v_tipo_id from sgc.tec_equipo_tipos where clave = 'otro';
      end if;
      for v_k in 1..v_n loop
        insert into sgc.tec_equipos
          (nombre, tipo, tipo_id, marca, modelo, estado, costo, moneda, costo_origen, fecha_compra,
           origen_solicitud_compra_id, activo, notas)
        values
          (left(btrim(v_it->>'descripcion'), 200), v_tipo, v_tipo_id,
           nullif(btrim(v_it->>'marca'), ''), nullif(btrim(v_it->>'modelo'), ''),
           'en_stock', nullif(v_it->>'precio_unitario', '')::numeric, coalesce(v_cot.moneda, 'DOP'), 'compra',
           p_fecha_compra, v_id, true, 'Registrado desde una compra ya realizada (EG5). Completar serie y datos.')
        returning id into v_eq;
        insert into sgc.tec_cotizacion_equipos (cotizacion_id, equipo_id, linea_idx)
        values (p_cotizacion_id, v_eq, v_idx - 1) on conflict do nothing;
        v_equipos := v_equipos + 1;
      end loop;
    end if;
  end loop;

  -- Aviso informativo (no pide aprobación) a quien aprueba compras tecnológicas.
  select nullif(valor, '')::uuid into v_aprobador from sgc.parametros where clave = 'compras_tec_aprobador';
  if v_aprobador is not null and v_aprobador is distinct from auth.uid() then
    perform sgc.notificar(v_aprobador, 'compra_tec', 'Compra tecnológica registrada (ya realizada)',
      format('%s registró una compra tecnológica ya hecha: %s%s.',
        coalesce((select nombre from sgc.usuarios where id = auth.uid()), 'Un usuario'), v_titulo,
        case when v_equipos > 0 then format(' (%s equipo(s) al inventario)', v_equipos) else '' end),
      '/tecnologia/compras?id=' || v_id::text);
  end if;

  return v_id;
end;
$$;
revoke all on function sgc.compra_tec_registrar_realizada(uuid, text, date, jsonb, uuid, text) from public, anon;
grant execute on function sgc.compra_tec_registrar_realizada(uuid, text, date, jsonb, uuid, text) to authenticated;
