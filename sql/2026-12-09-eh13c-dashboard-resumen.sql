-- EH13c — sgc.dashboard_resumen(): los ~23 datos del Dashboard en UNA llamada.
-- security invoker: corre con la RLS de quien llama, igual que las consultas sueltas que reemplaza.
-- Las fechas las manda el cliente (mismas que usaba) para no cambiar ningún criterio de negocio.
-- Cada pieza va en su bloque protegido: si una falla, esa clave queda ausente y el cliente la pide como antes.
-- Reversa: sql/_reversa/2026-12-09-eh13c-dashboard-resumen.sql
create or replace function sgc.dashboard_resumen(
  p_solo_reales boolean, p_desde date, p_hoy date, p_desde29 date, p_venc30 date)
returns jsonb language plpgsql stable security invoker set search_path to 'sgc','pg_temp'
as $$
declare r jsonb := '{}'::jsonb; v jsonb; n bigint;
begin
  begin select coalesce(jsonb_agg(jsonb_build_object('id',a.id,'precio_estimado',a.precio_estimado,'stock_minimo',a.stock_minimo,'activo',a.activo,'categoria_id',a.categoria_id,'categoria',case when c.id is null then null else jsonb_build_object('nombre',c.nombre) end)),'[]'::jsonb) into v
    from sgc.articulos a left join sgc.categorias_inventario c on c.id = a.categoria_id where (not p_solo_reales or a.es_prueba = false);
    r := r || jsonb_build_object('articulos', v); exception when others then null; end;
  begin select coalesce(jsonb_agg(jsonb_build_object('articulo_id',s.articulo_id,'cantidad',s.cantidad)),'[]'::jsonb) into v
    from sgc.stock_por_bodega s left join sgc.bodegas b on b.id = s.bodega_id where (not p_solo_reales or coalesce(b.es_prueba,false) = false);
    r := r || jsonb_build_object('stock', v); exception when others then null; end;
  begin select coalesce(jsonb_object_agg(f, t),'{}'::jsonb) into v from (
      select e.fecha::text f, sum(coalesce((select sum(d.cantidad) from sgc.detalle_entradas d where d.entrada_id = e.id),0)) t
      from sgc.entradas_inventario e where e.fecha >= p_desde and (not p_solo_reales or e.es_prueba = false) group by e.fecha) x;
    r := r || jsonb_build_object('entradas_por_dia', v); exception when others then null; end;
  begin select coalesce(jsonb_object_agg(f, t),'{}'::jsonb) into v from (
      select e.fecha::text f, sum(coalesce((select sum(d.cantidad) from sgc.detalle_salidas d where d.salida_id = e.id),0)) t
      from sgc.salidas_inventario e where e.fecha >= p_desde and (not p_solo_reales or e.es_prueba = false) group by e.fecha) x;
    r := r || jsonb_build_object('salidas_por_dia', v); exception when others then null; end;
  begin select coalesce(jsonb_agg(jsonb_build_object('estado',o.estado,'fecha',o.fecha,'total',o.total)),'[]'::jsonb) into v from sgc.ordenes_compra o where (not p_solo_reales or o.es_prueba = false);
    r := r || jsonb_build_object('ordenes', v); exception when others then null; end;
  begin select coalesce(jsonb_agg(jsonb_build_object('activo',e.activo,'departamento',e.departamento)),'[]'::jsonb) into v from sgc.empleados e where (not p_solo_reales or e.es_prueba = false);
    r := r || jsonb_build_object('empleados', v); exception when others then null; end;
  begin select coalesce(jsonb_agg(jsonb_build_object('estado',a.estado)),'[]'::jsonb) into v from sgc.asistencia a
    where a.fecha = p_hoy and (not p_solo_reales or exists (select 1 from sgc.empleados e where e.id = a.empleado_id and e.es_prueba = false));
    r := r || jsonb_build_object('asistencia_hoy', v); exception when others then null; end;
  begin select coalesce(jsonb_agg(jsonb_build_object('estado',p.estado,'presupuesto',p.presupuesto)),'[]'::jsonb) into v from sgc.proyectos p where (not p_solo_reales or p.es_prueba = false);
    r := r || jsonb_build_object('proyectos', v); exception when others then null; end;
  begin select coalesce(jsonb_agg(jsonb_build_object('estado',x.estado,'activo',x.activo)),'[]'::jsonb) into v from sgc.vehiculos x where (not p_solo_reales or x.es_prueba = false);
    r := r || jsonb_build_object('vehiculos', v); exception when others then null; end;
  begin select coalesce(jsonb_agg(jsonb_build_object('estado',m.estado,'fecha',m.fecha,'vehiculo',case when ve.id is null then null else jsonb_build_object('placa',ve.placa,'marca',ve.marca,'modelo',ve.modelo,'color',ve.color) end)),'[]'::jsonb) into v
    from sgc.mantenimientos m left join sgc.vehiculos ve on ve.id = m.vehiculo_id where (not p_solo_reales or m.es_prueba = false);
    r := r || jsonb_build_object('mantenimientos', v); exception when others then null; end;
  begin select count(*) into n from sgc.solicitudes_material where estado = 'pendiente';
    select coalesce(jsonb_agg(t order by (t->>'created_at') desc),'[]'::jsonb) into v from (
      select jsonb_build_object('proyecto',case when p.id is null then null else jsonb_build_object('nombre',p.nombre) end,'solicitante',case when u.id is null then null else jsonb_build_object('nombre',u.nombre) end,'urgencia',s.urgencia,'created_at',s.created_at) t
      from sgc.solicitudes_material s left join sgc.proyectos p on p.id = s.proyecto_id left join sgc.usuarios u on u.id = s.solicitante_id
      where s.estado = 'pendiente' order by s.created_at desc limit 5) q;
    r := r || jsonb_build_object('solicitudes_material_count', n, 'solicitudes_material', v); exception when others then null; end;
  begin select count(*) into n from sgc.solicitudes_compra where estado = 'pendiente';
    select coalesce(jsonb_agg(t order by (t->>'created_at') desc),'[]'::jsonb) into v from (
      select jsonb_build_object('proyecto',case when p.id is null then null else jsonb_build_object('nombre',p.nombre) end,'solicitante',case when u.id is null then null else jsonb_build_object('nombre',u.nombre) end,'created_at',s.created_at) t
      from sgc.solicitudes_compra s left join sgc.proyectos p on p.id = s.proyecto_id left join sgc.usuarios u on u.id = s.solicitante_id
      where s.estado = 'pendiente' order by s.created_at desc limit 5) q;
    r := r || jsonb_build_object('solicitudes_compra_count', n, 'solicitudes_compra', v); exception when others then null; end;
  begin select count(*) into n from sgc.bitacoras where fecha >= p_desde and (not p_solo_reales or es_prueba = false); r := r || jsonb_build_object('bitacoras_semana', n); exception when others then null; end;
  begin select count(*) into n from sgc.salidas_inventario where estado = 'despachado' and (not p_solo_reales or es_prueba = false); r := r || jsonb_build_object('entregas_pendientes', n); exception when others then null; end;
  begin select count(*) into n from sgc.salidas_inventario where estado = 'entregado_incompleto' and fecha >= p_desde29 and (not p_solo_reales or es_prueba = false); r := r || jsonb_build_object('entregas_incompletas', n); exception when others then null; end;
  begin select count(*) into n from sgc.expedientes_legales where estado <> 'cerrado'; r := r || jsonb_build_object('expedientes_abiertos', n); exception when others then null; end;
  begin select count(*) into n from sgc.contratos where estado in ('firmado','en_revision') and fecha_vencimiento is not null and fecha_vencimiento <= p_venc30; r := r || jsonb_build_object('contratos_por_vencer', n); exception when others then null; end;
  begin select count(*) into n from sgc.tareas where asignado_a = auth.uid() and estado in ('pendiente','en_progreso'); r := r || jsonb_build_object('mis_tareas', n); exception when others then null; end;
  begin select count(*) into n from sgc.solicitudes_ausencia a where a.estado = 'pendiente' and (not p_solo_reales or exists (select 1 from sgc.empleados e where e.id = a.empleado_id and e.es_prueba = false)); r := r || jsonb_build_object('ausencias_pendientes', n); exception when others then null; end;
  begin select count(*) into n from sgc.avisos_flota where estado = 'pendiente' and (not p_solo_reales or es_prueba = false); r := r || jsonb_build_object('flota_avisos', n); exception when others then null; end;
  begin select count(*) into n from sgc.avisos_flota where estado = 'pendiente' and (not p_solo_reales or es_prueba = false)
      and tipo in ('seguro','seguro_por_vencer','matricula','matricula_por_vencer','licencia','licencia_por_vencer','licencia_vencida','documento','documento_por_vencer'); r := r || jsonb_build_object('flota_docs', n); exception when others then null; end;
  begin select count(*) into n from sgc.checklists_vehiculo where fecha = p_hoy and (not p_solo_reales or es_prueba = false); r := r || jsonb_build_object('checklists_hoy', n); exception when others then null; end;
  begin select count(*) into n from sgc.app_error_reports where created_at >= (p_desde::text || 'T00:00:00')::timestamptz; r := r || jsonb_build_object('errores_7d', n); exception when others then null; end;
  return r;
end $$;
revoke all on function sgc.dashboard_resumen(boolean,date,date,date,date) from public, anon;
grant execute on function sgc.dashboard_resumen(boolean,date,date,date,date) to authenticated;
