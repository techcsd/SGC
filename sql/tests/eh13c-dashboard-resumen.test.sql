-- EH13c — dashboard_resumen() debe dar los MISMOS números que las consultas sueltas, como un admin real.
-- Corre en transacción; sin efectos.
begin;
do $$
declare uid uuid; r jsonb; solo boolean; n bigint; k text;
begin
  select ur.usuario_id into uid from sgc.usuarios_roles ur join sgc.roles ro on ro.id = ur.rol_id where ro.codigo = 'admin' limit 1;
  assert uid is not null, 'hay un admin';
  perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
  set local role authenticated;
  assert has_function_privilege('authenticated','sgc.dashboard_resumen(boolean,date,date,date,date)','execute'), 'authenticated';
  foreach solo in array array[true,false] loop
    r := sgc.dashboard_resumen(solo, current_date-6, current_date, current_date-29, current_date+30);
    foreach k in array array['articulos','stock','entradas_por_dia','salidas_por_dia','ordenes','empleados','asistencia_hoy','proyectos','vehiculos','mantenimientos','solicitudes_material','solicitudes_compra','solicitudes_material_count','solicitudes_compra_count','bitacoras_semana','entregas_pendientes','entregas_incompletas','expedientes_abiertos','contratos_por_vencer','mis_tareas','ausencias_pendientes','flota_avisos','flota_docs','checklists_hoy','errores_7d'] loop
      assert r ? k, 'falta la clave ' || k || ' (solo_reales=' || solo || ')';
    end loop;
    select count(*) into n from sgc.articulos where (not solo or es_prueba = false);
    assert jsonb_array_length(r->'articulos') = n, 'articulos';
    select count(*) into n from sgc.ordenes_compra where (not solo or es_prueba = false);
    assert jsonb_array_length(r->'ordenes') = n, 'ordenes';
    select count(*) into n from sgc.empleados where (not solo or es_prueba = false);
    assert jsonb_array_length(r->'empleados') = n, 'empleados';
    select count(*) into n from sgc.proyectos where (not solo or es_prueba = false);
    assert jsonb_array_length(r->'proyectos') = n, 'proyectos';
    select count(*) into n from sgc.vehiculos where (not solo or es_prueba = false);
    assert jsonb_array_length(r->'vehiculos') = n, 'vehiculos';
    select count(*) into n from sgc.mantenimientos where (not solo or es_prueba = false);
    assert jsonb_array_length(r->'mantenimientos') = n, 'mantenimientos';
    select count(*) into n from sgc.stock_por_bodega s left join sgc.bodegas b on b.id = s.bodega_id where (not solo or coalesce(b.es_prueba,false) = false);
    assert jsonb_array_length(r->'stock') = n, 'stock';
    select count(*) into n from sgc.solicitudes_compra where estado = 'pendiente';
    assert (r->>'solicitudes_compra_count')::bigint = n, 'solicitudes_compra';
    select count(*) into n from sgc.solicitudes_material where estado = 'pendiente';
    assert (r->>'solicitudes_material_count')::bigint = n, 'solicitudes_material';
    select count(*) into n from sgc.salidas_inventario where estado = 'despachado' and (not solo or es_prueba = false);
    assert (r->>'entregas_pendientes')::bigint = n, 'entregas_pendientes';
    select count(*) into n from sgc.avisos_flota where estado = 'pendiente' and (not solo or es_prueba = false);
    assert (r->>'flota_avisos')::bigint = n, 'flota_avisos';
    select count(*) into n from sgc.bitacoras where fecha >= current_date-6 and (not solo or es_prueba = false);
    assert (r->>'bitacoras_semana')::bigint = n, 'bitacoras';
    select count(*) into n from sgc.solicitudes_ausencia a where a.estado = 'pendiente' and (not solo or exists (select 1 from sgc.empleados e where e.id = a.empleado_id and e.es_prueba = false));
    assert (r->>'ausencias_pendientes')::bigint = n, 'ausencias';
    select coalesce(sum(d.cantidad),0) into n from sgc.detalle_salidas d join sgc.salidas_inventario s on s.id = d.salida_id where s.fecha >= current_date-6 and (not solo or s.es_prueba = false);
    assert (select coalesce(sum(value::numeric),0) from jsonb_each_text(r->'salidas_por_dia')) = n, 'salidas_por_dia';
  end loop;
  -- sin sesión no ejecuta
  assert not has_function_privilege('anon','sgc.dashboard_resumen(boolean,date,date,date,date)','execute'), 'anon no';
end $$;
rollback;
