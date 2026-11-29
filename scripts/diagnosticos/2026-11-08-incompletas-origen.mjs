// SOLO LECTURA — ¿por qué camino se confirmaron las salidas con cantidad_recibida NULL?
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const sql = `select case when s.recibido_por is not null and s.entregado_por is null then 'receptor_en_su_dispositivo'
    when s.entregado_por is not null and s.recibido_por is null then 'entregado_por_chofer_o_despachante'
    when s.entregado_por is not null and s.recibido_por is not null then 'ambos'
    else 'otro' end camino,
  count(distinct s.id) salidas,
  count(distinct s.id) filter (where exists (select 1 from sgc.detalle_salidas d where d.salida_id=s.id and d.cantidad_recibida is null)) con_nulas,
  count(distinct s.id) filter (where s.estado='entregado_incompleto') incompletas
  from sgc.salidas_inventario s where not s.es_prueba and s.estado in ('entregado','entregado_incompleto') group by 1 order by 2 desc`;
if (!/^\s*select/i.test(sql)) throw new Error('solo lectura');
for (const r of await dbQuery(env, sql)) console.log(JSON.stringify(r));
