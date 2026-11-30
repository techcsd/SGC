// SOLO LECTURA — por qué las salidas quedan entregado_incompleto (real, sin es_prueba)
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const S = [
['causa por salida incompleta: lineas con cantidad_recibida NULL vs menor a lo enviado', `with l as (select s.id, count(*) lineas, count(*) filter (where d.cantidad_recibida is null) nulas, count(*) filter (where d.cantidad_recibida is not null and d.cantidad_recibida < d.cantidad) menores from sgc.salidas_inventario s join sgc.detalle_salidas d on d.salida_id=s.id where not s.es_prueba and s.estado='entregado_incompleto' group by s.id) select count(*) salidas, count(*) filter (where nulas>0 and menores=0) solo_nulas, count(*) filter (where nulas=0 and menores>0) solo_faltante_real, count(*) filter (where nulas>0 and menores>0) ambas, count(*) filter (where nulas=0 and menores=0) ninguna from l`],
['lineas de salidas entregado/incompleto: distribucion cantidad_recibida', `select s.estado, count(*) lineas, count(*) filter (where d.cantidad_recibida is null) nulas, count(*) filter (where d.cantidad_recibida=d.cantidad) iguales, count(*) filter (where d.cantidad_recibida<d.cantidad) menores, count(*) filter (where d.cantidad_recibida>d.cantidad) mayores from sgc.salidas_inventario s join sgc.detalle_salidas d on d.salida_id=s.id where not s.es_prueba and s.estado in ('entregado','entregado_incompleto') group by 1`],
['incompletas por mes de entrega (¿cambió algo?)', `select to_char(entregado_en,'YYYY-MM') mes, count(*) filter (where estado='entregado_incompleto') incompletas, count(*) filter (where estado='entregado') completas from sgc.salidas_inventario where not es_prueba and estado in ('entregado','entregado_incompleto') group by 1 order by 1`],
];
for (const [t, sql] of S) { console.log(`\n## ${t}`); if (!/^\s*(with|select)/i.test(sql)) throw new Error('solo lectura');
  try { for (const r of await dbQuery(env, sql)) console.log(JSON.stringify(r)); } catch (e) { console.log('ERR ' + String(e.message).slice(0,250)); } }
