-- EF4 (R4 de Raykler) — «Solo almacén» NO debe crear una solicitud de compra por sorpresa.
-- Antes: lo que el almacén no alcanzaba a cubrir (y los renglones sin artículo del catálogo) se iba SIEMPRE a una
-- solicitud de compra automática. Ahora el aprobador decide con `p_faltante_a_compra`:
--   true  (defecto, = comportamiento de siempre; lo usa la app 2.78.2 que manda 7 args) → el faltante va a compra.
--   false → el faltante queda PENDIENTE en la requisición (despacho parcial existente, 'por_despachar'); renglón sin
--           artículo del catálogo en «Del almacén» → error accionable; si no se despacha ni compra nada → error claro.
-- Renglones 'comprar' (ED18) siguen yendo a compra siempre. La función devuelve además un resumen exacto
-- (a_compra, pendiente, pendiente_total) SIN quitar los campos que ya lee la app.
-- Se reemplaza la firma de 7 args por la de 8 (con default) en la MISMA transacción: dos overloads romperían la
-- resolución de PostgREST. Las llamadas de 7 args siguen funcionando por el default.
-- Cuerpo base: sql/2026-12-01-ed-requisicion-modo-compra.sql (definición viva).
-- Reversa: sql/_reversa/2026-12-04-ef4-aprobar-requisicion-faltante.sql
drop function if exists sgc.aprobar_requisicion(uuid, uuid, date, text, text, jsonb, uuid);
create or replace function sgc.aprobar_requisicion(
  p_solicitud_id uuid, p_bodega_id uuid, p_fecha date, p_responsable text,
  p_observaciones text, p_items jsonb, p_responsable_id uuid default null,
  p_faltante_a_compra boolean default true)
returns jsonb
language plpgsql
security definer
set search_path to 'sgc', 'pg_temp'
as $function$
declare
  v_sol sgc.solicitudes_material%rowtype;
  v_item jsonb; v_articulo_id uuid; v_cant numeric; v_stock numeric; v_desp numeric; v_falt numeric;
  v_nombre text; v_codigo text; v_desc text; v_talla text; v_unidad text; v_item_id uuid;
  v_despacho jsonb := '[]'::jsonb; v_compra jsonb := '[]'::jsonb;
  v_falt_total numeric := 0; v_desp_total numeric := 0;
  v_salida_id uuid; v_sc_id uuid; v_fase int; v_has_cuadre boolean := false;
  v_auto boolean;
  v_estado text;
  v_unidad_cap text; v_factor numeric;
  v_autoaprobada boolean := false;   -- CO4
  v_pend numeric;                    -- DB9
  v_modo text;                       -- ED18
  v_a_compra_total numeric := 0;     -- ED18: cantidad enviada a compra por modo 'comprar'
  v_n_comprar int := 0; v_n_despachar int := 0;
  v_todo_comprar boolean;
  v_pendiente jsonb := '[]'::jsonb;    -- EF4: lo que queda pendiente en la requisición (no va a compra)
  v_pend_total numeric := 0;
  v_desc_resumen text;
begin
  if auth.uid() is null then raise exception 'No autenticado'; end if;
  select * into v_sol from sgc.solicitudes_material where id = p_solicitud_id for update;
  if not found then raise exception 'Requisición no encontrada.'; end if;
  if v_sol.estado <> 'pendiente' then raise exception 'Esta requisición ya fue procesada.'; end if;
  if not (sgc.is_admin() or sgc.tiene_modulo('inventario')) then
    raise exception 'No autorizado para aprobar requisiciones.';
  end if;
  if v_sol.solicitante_id = auth.uid() and not sgc.is_admin() then
    -- CO4 — con el permiso explícito, el autor SÍ puede; queda marcada para que
    -- gerencia/dirección lo vea (auditoría), no es un escape silencioso.
    if sgc.puede_autoaprobar_requisicion() then
      v_autoaprobada := true;
    else
      raise exception 'No puedes aprobar tu propia requisición.';
    end if;
  end if;

  -- ED18 — validar `modo` y la regla del almacén (solo puede faltar si TODO va a compra).
  if exists (select 1 from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i
             where coalesce(nullif(i->>'modo',''), 'despachar') not in ('despachar', 'comprar')) then
    raise exception 'Modo de renglón no válido: usa «despachar» o «comprar».';
  end if;
  select coalesce(bool_and(coalesce(nullif(i->>'modo',''), 'despachar') = 'comprar'), false)
    into v_todo_comprar
    from jsonb_array_elements(coalesce(p_items, '[]'::jsonb)) i;
  if p_bodega_id is null and not v_todo_comprar then
    raise exception 'Elige el almacén de despacho, o marca todos los renglones como «Comprar».';
  end if;

  select coalesce((select valor from sgc.parametros where clave = 'requisicion_auto_conduce'), 'true') = 'true'
    into v_auto;

  select fase_activa into v_fase from sgc.cuadre_obra where proyecto_id = v_sol.proyecto_id;
  v_has_cuadre := found;

  for v_item in select * from jsonb_array_elements(p_items)
  loop
    v_articulo_id := nullif(v_item->>'articulo_id', '')::uuid;
    v_cant := coalesce((v_item->>'cantidad')::numeric, 0);
    v_item_id := nullif(v_item->>'item_id', '')::uuid;
    v_modo := coalesce(nullif(v_item->>'modo', ''), 'despachar');
    if v_item_id is not null and exists (
      select 1 from sgc.solicitud_material_items smi
      where smi.id = v_item_id and coalesce(smi.estado,'pendiente') = 'cancelada'
    ) then continue; end if;
    -- DB9 — capa la cantidad al PENDIENTE real del renglón (solicitado − despachado −
    -- cubierto por material llegado a la obra, CD7/BV4). Los renglones agregados por el
    -- aprobador (item_id null) no se capan: no existen en el pedido.
    if v_item_id is not null then
      v_pend := sgc.requisicion_item_pendiente(v_item_id);
      if v_pend is not null and v_cant > v_pend then
        v_cant := v_pend;
      end if;
    end if;
    if v_cant <= 0 then continue; end if;
    v_desc := coalesce(v_item->>'descripcion', '');
    v_talla := nullif(v_item->>'talla', '');
    v_unidad := nullif(v_item->>'unidad', '');
    v_nombre := null; v_codigo := null;

    if v_articulo_id is not null then
      select coalesce(s.cantidad, 0), a.nombre, a.codigo into v_stock, v_nombre, v_codigo
      from sgc.articulos a
      left join sgc.stock_por_bodega s on s.articulo_id = a.id and s.bodega_id = p_bodega_id
      where a.id = v_articulo_id;
      v_stock := coalesce(v_stock, 0);
      -- ED18 — 'comprar': nada sale del almacén aunque haya stock (la decisión es del aprobador).
      v_desp := case when v_modo = 'comprar' then 0 else least(v_cant, v_stock) end;
      if v_desc = '' then v_desc := coalesce(v_nombre, ''); end if;
      -- CJ7 — recordar en el renglón el artículo con que se despacha (solo si se despacha).
      if v_item_id is not null and v_modo <> 'comprar' then
        update sgc.solicitud_material_items
           set articulo_despacho_id = v_articulo_id
         where id = v_item_id and articulo_despacho_id is null;
      end if;
    else
      -- EF4 — un renglón libre (sin artículo del catálogo) en «Del almacén» no puede despacharse; antes se iba a
      -- compra en silencio. Si el aprobador no pidió el faltante a compra, se bloquea con un mensaje accionable.
      if v_modo <> 'comprar' and not coalesce(p_faltante_a_compra, true) then
        raise exception 'El renglón «%» no está en el catálogo: mapéalo al catálogo o márcalo como Comprar.', coalesce(nullif(v_desc, ''), 'sin nombre');
      end if;
      v_desp := 0;
    end if;

    v_falt := v_cant - v_desp;

    if v_modo = 'comprar' then v_n_comprar := v_n_comprar + 1; else v_n_despachar := v_n_despachar + 1; end if;

    if v_desp > 0 then
      v_unidad_cap := null; v_factor := 1;
      if v_item_id is not null then
        select smi.unidad_capturada, coalesce(smi.factor_aplicado, 1)
          into v_unidad_cap, v_factor
          from sgc.solicitud_material_items smi where smi.id = v_item_id;
      end if;
      v_despacho := v_despacho || jsonb_build_object(
        'articulo_id', v_articulo_id, 'cantidad', v_desp, 'talla', v_item->>'talla',
        'unidad_capturada', v_unidad_cap, 'factor_aplicado', coalesce(v_factor, 1),
        'origen_item_id', v_item_id);   -- CJ7
      v_desp_total := v_desp_total + v_desp;
    end if;
    v_desc_resumen := (case when v_codigo is not null then '[' || v_codigo || '] ' || v_desc else v_desc end)
      || case when v_talla is not null then ' (Talla ' || v_talla || ')' else '' end;
    if v_falt > 0 and v_modo <> 'comprar' and not coalesce(p_faltante_a_compra, true) then
      -- EF4 — el faltante NO se compra: queda pendiente de despacho en la requisición.
      v_pendiente := v_pendiente || jsonb_build_object('descripcion', v_desc_resumen, 'cantidad', v_falt);
      v_pend_total := v_pend_total + v_falt;
    elsif v_falt > 0 then
      v_compra := v_compra || jsonb_build_object(
        'descripcion',
          (case when v_codigo is not null then '[' || v_codigo || '] ' || v_desc else v_desc end)
          || case when v_talla is not null then ' (Talla ' || v_talla || ')' else '' end,
        'cantidad', v_falt, 'proveedor_sugerido', null,
        'articulo_id', v_articulo_id,
        'unidad', v_unidad,
        'origen_item_id', v_item_id);
      v_falt_total := v_falt_total + v_falt;
      if v_modo = 'comprar' then v_a_compra_total := v_a_compra_total + v_falt; end if;
    end if;

    if v_auto and v_has_cuadre and v_articulo_id is not null and v_desp > 0 then
      insert into sgc.cuadre_consumo (proyecto_id, articulo_id, fase, cantidad, requisicion_id)
      values (v_sol.proyecto_id, v_articulo_id, v_fase, v_desp, p_solicitud_id);
      perform sgc.evaluar_alerta_cuadre(v_sol.proyecto_id, v_articulo_id, v_fase, v_desp, p_solicitud_id);
    end if;
  end loop;

  -- EF4 — si no se despacha ni se compra nada, no se «aprueba en vacío».
  if jsonb_array_length(v_despacho) = 0 and jsonb_array_length(v_compra) = 0 then
    raise exception 'No hay nada que despachar ni comprar: el almacén no tiene existencias de lo que elegiste. Marca los renglones como Comprar o activa «Enviar a compra lo que no alcance».';
  end if;

  if v_auto and jsonb_array_length(v_despacho) > 0 then
    v_salida_id := sgc.registrar_salida_inventario(
      p_fecha, p_bodega_id, v_sol.proyecto_id, 'uso_proyecto', p_responsable, p_observaciones, auth.uid(), v_despacho, p_responsable_id);
    if v_salida_id is not null then
      update sgc.salidas_inventario set origen_requisicion_id = p_solicitud_id where id = v_salida_id;
    end if;
  end if;

  if jsonb_array_length(v_compra) > 0 then
    insert into sgc.solicitudes_compra (proyecto_id, solicitante_id, estado, notas, origen_requisicion_id)
    values (v_sol.proyecto_id, v_sol.solicitante_id, 'pendiente',
            case when v_n_comprar > 0
                 then 'Generada automáticamente al aprobar la requisición: renglones enviados a compra por el aprobador' ||
                      case when v_falt_total > v_a_compra_total then ' y faltante de lo despachado.' else '.' end
                 else 'Generada automáticamente por el faltante de la requisición al aprobar.' end,
            p_solicitud_id)
    returning id into v_sc_id;
    insert into sgc.solicitud_compra_items (solicitud_id, descripcion, cantidad, proveedor_sugerido, articulo_id, unidad, origen_item_id)
    select v_sc_id, i->>'descripcion', (i->>'cantidad')::numeric, i->>'proveedor_sugerido',
           nullif(i->>'articulo_id','')::uuid, nullif(i->>'unidad',''), nullif(i->>'origen_item_id','')::uuid
    from jsonb_array_elements(v_compra) as i;
  end if;

  -- CJ7 — marca despachada contando por renglón (función compartida), no por artículo.
  update sgc.solicitud_material_items smi
     set estado = 'despachada'
   where smi.solicitud_id = p_solicitud_id
     and coalesce(smi.estado,'pendiente') = 'pendiente'
     and coalesce(smi.cantidad,0) <= sgc.requisicion_item_despachado(smi.id);

  v_estado := sgc.requisicion_estado_despacho(p_solicitud_id);

  update sgc.solicitudes_material
     set estado = v_estado,
         salida_id = coalesce(v_salida_id, salida_id),
         solicitud_compra_id = coalesce(v_sc_id, solicitud_compra_id),
         bodega_id = coalesce(p_bodega_id, bodega_id), atendido_por = auth.uid(), atendido_en = now(), updated_at = now(),
         autoaprobada = v_autoaprobada
   where id = p_solicitud_id;

  -- CO4 — aviso a gerencia/dirección cuando el autor se aprobó a sí mismo.
  if v_autoaprobada then
    perform sgc.notificar_modulo('direccion', 'requisicion',
      'Requisición aprobada por su propio autor',
      format('%s aprobó su propia requisición (permiso de autoaprobación).',
        coalesce((select nombre from sgc.usuarios where id = auth.uid()), 'Un usuario')),
      '/inventario/requisiciones?id=' || p_solicitud_id::text, p_solicitud_id, 'solicitud_material');
  end if;

  return jsonb_build_object('salida_id', v_salida_id, 'solicitud_compra_id', v_sc_id,
    'despachado_total', v_desp_total, 'faltante_total', v_falt_total,
    'auto_conduce', v_auto, 'estado', v_estado, 'autoaprobada', v_autoaprobada,
    'a_compra_total', v_a_compra_total, 'renglones_comprar', v_n_comprar, 'renglones_despachar', v_n_despachar,
    -- EF4 — resumen exacto (campos NUEVOS; los anteriores se mantienen para la app 2.78.2)
    'faltante_a_compra', coalesce(p_faltante_a_compra, true),
    'a_compra', v_compra, 'pendiente', v_pendiente, 'pendiente_total', v_pend_total);
end;
$function$;


revoke all on function sgc.aprobar_requisicion(uuid, uuid, date, text, text, jsonb, uuid, boolean) from public, anon;
grant execute on function sgc.aprobar_requisicion(uuid, uuid, date, text, text, jsonb, uuid, boolean) to authenticated, service_role;
