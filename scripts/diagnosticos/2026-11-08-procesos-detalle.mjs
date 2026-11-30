// SOLO LECTURA — detalle de procesos abiertos/incumplidos, excluyendo es_prueba.
//   doppler run -p amp -c prd -- node scripts/diagnosticos/2026-11-08-procesos-detalle.mjs --env prod --yes
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const S = [
['prueba vs real (rutas, salidas, solicitudes_material, avisos_flota)', `select 'rutas' t, count(*) filter (where es_prueba) prueba, count(*) filter (where not es_prueba) real from sgc.rutas union all select 'salidas', count(*) filter (where es_prueba), count(*) filter (where not es_prueba) from sgc.salidas_inventario union all select 'sol_material', count(*) filter (where es_prueba), count(*) filter (where not es_prueba) from sgc.solicitudes_material union all select 'avisos_flota', count(*) filter (where es_prueba), count(*) filter (where not es_prueba) from sgc.avisos_flota`],
['items de solicitud: estado del item vs estado de la solicitud (real)', `select sm.estado sol_estado, i.estado item_estado, count(*) n from sgc.solicitud_material_items i join sgc.solicitudes_material sm on sm.id=i.solicitud_id where not sm.es_prueba group by 1,2 order by 3 desc`],
['salidas por estado, real, edad', `select estado, count(*) n, count(*) filter (where created_at < now()-interval '7 days') mayor_7d, count(*) filter (where created_at < now()-interval '30 days') mayor_30d, count(*) filter (where entregado_en is null) sin_entregado_en, count(*) filter (where recibido_en is null) sin_recibido_en, count(*) filter (where ruta_id is null) sin_ruta from sgc.salidas_inventario where not es_prueba group by 1 order by 2 desc`],
['salidas despachado/entregado_incompleto: los 10 mas viejos', `select id, estado, created_at::date, transito_at::date, entregado_en::date, ruta_id is not null con_ruta from sgc.salidas_inventario where not es_prueba and estado in ('despachado','entregado_incompleto') order by created_at limit 10`],
['rutas planificadas con fecha pasada (real)', `select estado, count(*) n, count(*) filter (where fecha < current_date) fecha_pasada, count(*) filter (where fecha < current_date - 7) pasada_7d, min(fecha) mas_vieja from sgc.rutas where not es_prueba and estado in ('planificada','en_curso') group by 1`],
['rutas completadas sin km_real / sin finalizada_at / sin trayecto (real)', `select count(*) total, count(*) filter (where km_real is null or km_real=0) sin_km_real, count(*) filter (where finalizada_at is null) sin_fin, count(*) filter (where iniciada_at is null) sin_inicio, count(*) filter (where trayecto_puntos is null) sin_trayecto from sgc.rutas where not es_prueba and estado='completada'`],
['paradas abiertas cuya ruta ya cerro', `select r.estado ruta_estado, p.estado parada_estado, count(*) n from sgc.ruta_paradas p join sgc.rutas r on r.id=p.ruta_id where not r.es_prueba and p.estado in ('pendiente','en_camino') group by 1,2 order by 3 desc`],
['avisos_flota pendientes por tipo (real)', `select tipo, severidad, count(*) n, min(created_at)::date mas_viejo, count(*) filter (where created_at < now()-interval '14 days') mayor_14d from sgc.avisos_flota where not es_prueba and estado='pendiente' group by 1,2 order by 3 desc`],
['cronograma: pendiente/en_curso con fecha_fin_plan vencida (real)', `select estado, count(*) n, count(*) filter (where fecha_fin_plan < current_date) vencidas, count(*) filter (where fecha_inicio_plan < current_date and fecha_inicio_real is null) debio_iniciar, count(*) filter (where justificacion_retraso is not null) con_justificacion from sgc.cronograma_tareas where not es_prueba and estado<>'completada' group by 1`],
['solicitudes_material abiertas (real)', `select estado, count(*) n, min(created_at)::date mas_vieja, count(*) filter (where created_at < now()-interval '7 days') mayor_7d, count(*) filter (where aviso_vencida_at is not null) con_aviso_vencida, count(*) filter (where salida_id is null) sin_salida from sgc.solicitudes_material where not es_prueba and estado in ('pendiente','por_despachar','parcial','entregada') group by 1 order by 2 desc`],
['mantenimientos abiertos (real)', `select estado, tipo, fecha, vehiculo_id is not null con_vehiculo from sgc.mantenimientos where not es_prueba and estado<>'completado' order by fecha`],
['entregas de vehiculo abiertas (real)', `select estado, tipo, created_at::date, requiere_revision, tiene_danos from sgc.vehiculo_entregas where not es_prueba and estado='abierta'`],
['transferencias de conduce ofrecidas (real)', `select estado, ofrecida_en::date, resuelta_en is null sin_resolver from sgc.conduce_transferencias where not es_prueba and estado='ofrecida' order by ofrecida_en`],
['tareas abiertas por antigüedad', `select estado, count(*) n, min(created_at)::date mas_vieja from sgc.tareas group by 1 having true`],
['solicitudes_compra pendientes', `select estado, count(*) n, min(created_at)::date mas_vieja, count(*) filter (where created_at < now()-interval '14 days') mayor_14d from sgc.solicitudes_compra where estado='pendiente' group by 1`],
['informes semanales en borrador', `select estado, count(*) n, min(created_at)::date mas_viejo from sgc.informes_semanales group by 1`],
['notificaciones omitidas/fallidas por canal', `select estado, count(*) n from sgc.notif_entregas where estado<>'enviada' group by 1`],
];
for (const [t, sql] of S) {
  console.log(`\n## ${t}`);
  if (!/^\s*select/i.test(sql)) throw new Error('solo lectura');
  try { const rows = await dbQuery(env, sql); if (!rows.length) console.log('(sin filas)'); for (const r of rows) console.log(JSON.stringify(r)); }
  catch (e) { console.log('ERR ' + String(e.message).slice(0, 200)); }
}
