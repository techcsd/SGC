-- Pruebas EF3 oc_actualizar (DEV, es_prueba). Termina en excepción 'RESULT: ...' (rollback).
do $$
declare
  admin_id uuid := '04a1547b-8e10-447d-89be-6248019c254b';
  sin_compras uuid := '00386592-6217-4104-b8f9-84b51463338b';
  P uuid := '8b98074e-594e-40a0-9033-7ccc791ab05d';
  V1 uuid := 'd44d50b6-1797-41f9-a6ee-0b566291f1cd';
  V2 uuid := 'e6034a46-60f1-41eb-951b-fa490149d46f';
  oc uuid; it1 uuid; r record; res jsonb := '{}'::jsonb; n int; sc uuid;
begin
  perform set_config('request.jwt.claim.sub', admin_id::text, true);
  set local role authenticated;
  oc := sgc.crear_orden_compra(V1, P, 'borrador', current_date, null, 100, 18, 118, 'nota', admin_id,
        '[{"descripcion":"A","cantidad":2,"precio_unitario":50,"total":100}]'::jsonb, 'proyecto', true, true);
  select id into it1 from sgc.orden_compra_items where orden_id = oc;

  -- feliz: cambia proveedor, notas, actualiza A (con id), agrega B, recalcula totales
  perform sgc.oc_actualizar(oc, V2, P, current_date, current_date + 7, 'editada', 'proyecto', true,
    jsonb_build_array(jsonb_build_object('id', it1, 'descripcion', 'A2', 'cantidad', 3, 'precio_unitario', 10),
                      jsonb_build_object('descripcion', 'B', 'cantidad', 1, 'precio_unitario', 70)));
  select * into r from sgc.ordenes_compra where id = oc;
  select count(*) into n from sgc.orden_compra_items where orden_id = oc;
  res := res || jsonb_build_object('feliz_prov', r.proveedor_id = V2, 'feliz_subtotal', r.subtotal, 'feliz_imp', r.impuesto, 'feliz_total', r.total,
         'feliz_renglones', n, 'feliz_item_conserva_id', exists (select 1 from sgc.orden_compra_items where id = it1 and descripcion = 'A2'));
  -- sin impuesto + oficina
  perform sgc.oc_actualizar(oc, V2, null, current_date, null, null, 'oficina', false,
    jsonb_build_array(jsonb_build_object('id', it1, 'descripcion', 'A2', 'cantidad', 3, 'precio_unitario', 10)));
  select * into r from sgc.ordenes_compra where id = oc;
  res := res || jsonb_build_object('oficina_sin_obra', r.proyecto_id is null, 'sin_itbis_total', r.total);
  -- validaciones
  begin perform sgc.oc_actualizar(oc, V2, P, current_date, null, null, 'proyecto', true, '[]'::jsonb); res := res || '{"sin_renglones":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('sin_renglones', sqlerrm); end;
  begin perform sgc.oc_actualizar(oc, V2, P, current_date, null, null, 'proyecto', true,
        jsonb_build_array(jsonb_build_object('id', gen_random_uuid(), 'descripcion', 'x', 'cantidad', 1, 'precio_unitario', 1))); res := res || '{"id_ajeno":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('id_ajeno', sqlerrm); end;
  -- con odoo_id → bloqueado
  reset role; update sgc.ordenes_compra set odoo_instancia_id = '0d9eb7bd-a00e-4e73-b62e-b8a9487a3cfe', odoo_id = 999999 where id = oc; set local role authenticated;
  begin perform sgc.oc_actualizar(oc, V2, P, current_date, null, null, 'proyecto', true,
        jsonb_build_array(jsonb_build_object('descripcion', 'x', 'cantidad', 1, 'precio_unitario', 1))); res := res || '{"odoo":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('odoo', sqlerrm); end;
  reset role; update sgc.ordenes_compra set odoo_id = null, odoo_instancia_id = null, estado = 'aprobada' where id = oc; set local role authenticated;
  begin perform sgc.oc_actualizar(oc, V2, P, current_date, null, null, 'proyecto', true,
        jsonb_build_array(jsonb_build_object('descripcion', 'x', 'cantidad', 1, 'precio_unitario', 1))); res := res || '{"aprobada":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('aprobada', sqlerrm); end;
  -- sin permiso de compras
  reset role; update sgc.ordenes_compra set estado = 'borrador' where id = oc;
  perform set_config('request.jwt.claim.sub', sin_compras::text, true); set local role authenticated;
  begin perform sgc.oc_actualizar(oc, V2, P, current_date, null, null, 'proyecto', true,
        jsonb_build_array(jsonb_build_object('descripcion', 'x', 'cantidad', 1, 'precio_unitario', 1))); res := res || '{"permiso":"NO BLOQUEADO"}';
  exception when others then res := res || jsonb_build_object('permiso', sqlerrm); end;
  reset role;
  select count(*) into n from sgc.auditoria where tabla = 'ordenes_compra' and registro_id = oc::text; res := res || jsonb_build_object('auditoria_oc', n);
  raise exception 'RESULT: %', res;
end $$;
