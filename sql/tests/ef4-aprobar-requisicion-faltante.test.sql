-- Pruebas EF4 (DEV; datos es_prueba). Corre en una transacción que termina en excepción 'RESULT: ...' (rollback).
-- Casos: (a) stock suficiente, solo almacén · (b) stock parcial con y sin faltante a compra · (c) renglón sin artículo ·
-- (d) nada que despachar ni comprar · (e) llamada con los 7 args viejos (app 2.78.2) conserva el comportamiento.
do $$
declare
  admin_id uuid := '04a1547b-8e10-447d-89be-6248019c254b';
  P uuid := '8b98074e-594e-40a0-9033-7ccc791ab05d';
  B uuid := '6e14fb8f-46b8-4960-ae64-52c18604c3bb';   -- almacén con stock
  A1 uuid := '404045b4-7208-4f2a-932e-94383769b042';  -- 2000 en B
  s uuid; it uuid; r jsonb; res jsonb := '{}'::jsonb; n int;

  function_dummy int;
begin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;

  -- (a) stock suficiente, solo almacén, sin faltante a compra → no se crea solicitud de compra
  insert into sgc.solicitudes_material (proyecto_id, solicitante_id, es_prueba) values (P, admin_id, true) returning id into s;
  insert into sgc.solicitud_material_items (solicitud_id, descripcion, cantidad, articulo_id) values (s, 'a', 5, A1) returning id into it;
  r := sgc.aprobar_requisicion(s, B, current_date, 'Prueba', null,
        jsonb_build_array(jsonb_build_object('item_id', it, 'articulo_id', A1, 'cantidad', 5, 'modo', 'despachar')), null, false);
  res := res || jsonb_build_object('a_sc_null', r->>'solicitud_compra_id' is null, 'a_desp', r->>'despachado_total', 'a_pend', r->>'pendiente_total');

  -- (b1) parcial (pide 3000, hay ≤2000) con faltante_a_compra=false → despacha lo que hay, el resto queda pendiente, sin compra
  insert into sgc.solicitudes_material (proyecto_id, solicitante_id, es_prueba) values (P, admin_id, true) returning id into s;
  insert into sgc.solicitud_material_items (solicitud_id, descripcion, cantidad, articulo_id) values (s, 'b', 3000, A1) returning id into it;
  r := sgc.aprobar_requisicion(s, B, current_date, 'Prueba', null,
        jsonb_build_array(jsonb_build_object('item_id', it, 'articulo_id', A1, 'cantidad', 3000, 'modo', 'despachar')), null, false);
  res := res || jsonb_build_object('b1_sc_null', r->>'solicitud_compra_id' is null, 'b1_pend_gt0', (r->>'pendiente_total')::numeric > 0,
        'b1_estado', r->>'estado');

  -- (b2) mismo caso con faltante_a_compra=true → el faltante va a compra
  insert into sgc.solicitudes_material (proyecto_id, solicitante_id, es_prueba) values (P, admin_id, true) returning id into s;
  insert into sgc.solicitud_material_items (solicitud_id, descripcion, cantidad, articulo_id) values (s, 'b2', 3000, A1) returning id into it;
  r := sgc.aprobar_requisicion(s, B, current_date, 'Prueba', null,
        jsonb_build_array(jsonb_build_object('item_id', it, 'articulo_id', A1, 'cantidad', 3000, 'modo', 'despachar')), null, true);
  res := res || jsonb_build_object('b2_sc_not_null', r->>'solicitud_compra_id' is not null);

  -- (c) renglón sin artículo en «Del almacén» con faltante_a_compra=false → error accionable
  insert into sgc.solicitudes_material (proyecto_id, solicitante_id, es_prueba) values (P, admin_id, true) returning id into s;
  insert into sgc.solicitud_material_items (solicitud_id, descripcion, cantidad) values (s, 'Renglon libre', 2) returning id into it;
  begin
    perform sgc.aprobar_requisicion(s, B, current_date, 'Prueba', null,
        jsonb_build_array(jsonb_build_object('item_id', it, 'cantidad', 2, 'descripcion', 'Renglon libre', 'modo', 'despachar')), null, false);
    res := res || '{"c":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('c', sqlerrm); end;

  -- (d) nada que despachar ni comprar (solo renglón libre … ya cubierto) → artículo sin stock en B
  insert into sgc.solicitudes_material (proyecto_id, solicitante_id, es_prueba) values (P, admin_id, true) returning id into s;
  insert into sgc.solicitud_material_items (solicitud_id, descripcion, cantidad, articulo_id)
    select s, 'd', 1, a.id from sgc.articulos a
     where not exists (select 1 from sgc.stock_por_bodega x where x.articulo_id = a.id and x.bodega_id = B and x.cantidad > 0) limit 1
    returning id, articulo_id into it, A1;
  begin
    perform sgc.aprobar_requisicion(s, B, current_date, 'Prueba', null,
        jsonb_build_array(jsonb_build_object('item_id', it, 'articulo_id', A1, 'cantidad', 1, 'modo', 'despachar')), null, false);
    res := res || '{"d":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('d', sqlerrm); end;

  -- (e) llamada con los 7 args viejos: el faltante SIGUE yendo a compra (default true)
  A1 := '404045b4-7208-4f2a-932e-94383769b042';
  insert into sgc.solicitudes_material (proyecto_id, solicitante_id, es_prueba) values (P, admin_id, true) returning id into s;
  insert into sgc.solicitud_material_items (solicitud_id, descripcion, cantidad, articulo_id) values (s, 'e', 3000, A1) returning id into it;
  r := sgc.aprobar_requisicion(s, B, current_date, 'Prueba', null,
        jsonb_build_array(jsonb_build_object('item_id', it, 'articulo_id', A1, 'cantidad', 3000)), null);
  res := res || jsonb_build_object('e_7args_sc_not_null', r->>'solicitud_compra_id' is not null);

  reset role;
  raise exception 'RESULT: %', res;
end $$;
