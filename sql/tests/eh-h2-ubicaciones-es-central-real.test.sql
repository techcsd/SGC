-- Solo las bodegas con es_central=true salen como centrales en ubicaciones_almacen.
do $$ begin
  assert (select count(*) from sgc.ubicaciones_almacen() where es_central) = (select count(*) from sgc.bodegas where activo and es_central and not coalesce(es_prueba,false)), 'es_central no coincide con la columna';
end $$;
