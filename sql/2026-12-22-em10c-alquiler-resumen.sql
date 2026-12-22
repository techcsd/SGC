-- EM10c: resumen de solo lectura del módulo Alquiler para Compa/el conector (contratos activos, horas del mes, por revisar).
create or replace function sgc.alquiler_resumen()
returns jsonb language plpgsql stable security definer set search_path = sgc, pg_temp as $$
begin
  if not sgc.alquiler_gestor() then raise exception 'No tienes acceso al módulo de alquiler.' using errcode = '42501'; end if;
  return jsonb_build_object(
    'contratos_activos', (select count(*) from sgc.alquiler_contratos where estado = 'activo'),
    'dias_por_revisar', (select count(*) from sgc.alquiler_reportes_diarios r join sgc.alquiler_contratos c on c.id = r.contrato_id
                          where c.estado = 'activo' and r.estado = 'por_revisar'),
    'contratos', coalesce((select jsonb_agg(jsonb_build_object(
        'codigo', c.codigo, 'cliente', cl.nombre, 'obra', c.obra_cliente, 'maquina', v.placa, 'desde', c.desde,
        'horas_aprobadas_mes', coalesce((select sum(r.horas_horometro) from sgc.alquiler_reportes_diarios r
                                          where r.contrato_id = c.id and r.estado = 'aprobado' and r.fecha >= date_trunc('month', current_date)), 0),
        'por_revisar', (select count(*) from sgc.alquiler_reportes_diarios r where r.contrato_id = c.id and r.estado = 'por_revisar'),
        'ultimo_reporte', (select max(r.fecha) from sgc.alquiler_reportes_diarios r where r.contrato_id = c.id)
      ) order by c.created_at desc)
      from sgc.alquiler_contratos c join sgc.clientes cl on cl.id = c.cliente_id join sgc.vehiculos v on v.id = c.vehiculo_id
      where c.estado = 'activo'), '[]'::jsonb));
end $$;
revoke all on function sgc.alquiler_resumen() from public, anon;
grant execute on function sgc.alquiler_resumen() to authenticated, service_role;
