do $$ begin
  assert exists (select 1 from information_schema.columns where table_schema='sgc' and table_name='reportes_usuario' and column_name='duplicado_de'), 'falta duplicado_de';
  assert not has_function_privilege('anon','sgc.reporte_usuario_editar(uuid,text,text)','execute'), 'anon no';
  assert has_function_privilege('authenticated','sgc.reporte_usuario_marcar_duplicado(uuid,uuid)','execute'), 'authenticated sí';
end $$;
