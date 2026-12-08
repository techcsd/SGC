do $$ begin
  assert has_function_privilege('authenticated','sgc.actualizar_orden_compra(uuid,text,date,text,numeric)','execute'), 'authenticated';
  assert not has_function_privilege('anon','sgc.listar_ordenes_compra(text,int)','execute'), 'anon no';
  assert not has_function_privilege('anon','sgc.oc_alinear_desde_odoo(uuid,text,numeric)','execute'), 'anon no';
end $$;
