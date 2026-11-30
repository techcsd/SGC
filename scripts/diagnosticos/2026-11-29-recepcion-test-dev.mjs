// Prueba en DEV (rollback siempre) del helper sgc.recepcion_aplicar_items. Solo --env dev.
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
if (env.entorno !== 'dev') throw new Error('solo dev');
const firmas = await dbQuery(env, `select p.proname, pg_get_function_identity_arguments(p.oid) args from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='sgc' and p.proname in ('entregar_conduce','conduce_confirmar_receptor','recepcion_aplicar_items') order by 1`);
console.log('firmas:', JSON.stringify(firmas));
const cols = await dbQuery(env, `select column_name from information_schema.columns where table_schema='sgc' and table_name='detalle_salidas' and column_name like 'faltante%'`);
console.log('cols:', JSON.stringify(cols));
const sql = `do $t$
declare s uuid; d1 uuid; d2 uuid; r text := ''; inc boolean; e text;
begin
  select salida_id into s from sgc.detalle_salidas group by salida_id having count(*)>=2 limit 1;
  if s is null then raise exception 'SIN_DATOS: no hay salida con 2 lineas en dev'; end if;
  select id into d1 from sgc.detalle_salidas where salida_id=s order by id limit 1;
  select id into d2 from sgc.detalle_salidas where salida_id=s and id<>d1 order by id limit 1;
  -- A) completo
  inc := sgc.recepcion_aplicar_items(s, null, true);
  r := r || 'A completo -> incompleto=' || inc || ' nulas=' || (select count(*) from sgc.detalle_salidas where salida_id=s and cantidad_recibida is null) || E'\\n';
  -- B) faltante en d1 con motivo
  inc := sgc.recepcion_aplicar_items(s, jsonb_build_array(jsonb_build_object('detalle_id',d1,'cantidad_recibida',0,'faltante_motivo','no_llego'),
         jsonb_build_object('detalle_id',d2,'cantidad_recibida',(select cantidad from sgc.detalle_salidas where id=d2))), false);
  r := r || 'B faltante -> incompleto=' || inc || ' motivo=' || coalesce((select faltante_motivo from sgc.detalle_salidas where id=d1),'null') || E'\\n';
  -- C) completo + items -> error
  begin perform sgc.recepcion_aplicar_items(s, jsonb_build_array(jsonb_build_object('detalle_id',d1,'cantidad_recibida',0)), true); r := r || 'C NO fallo (MAL)' || E'\\n';
  exception when others then r := r || 'C error ok: ' || sqlerrm || E'\\n'; end;
  -- D) mayor que enviado -> error
  begin perform sgc.recepcion_aplicar_items(s, jsonb_build_array(jsonb_build_object('detalle_id',d1,'cantidad_recibida',999999)), false); r := r || 'D NO fallo (MAL)' || E'\\n';
  exception when others then r := r || 'D error ok: ' || sqlerrm || E'\\n'; end;
  -- E) motivo invalido -> error
  begin perform sgc.recepcion_aplicar_items(s, jsonb_build_array(jsonb_build_object('detalle_id',d1,'cantidad_recibida',0,'faltante_motivo','x')), false); r := r || 'E NO fallo (MAL)' || E'\\n';
  exception when others then r := r || 'E error ok: ' || sqlerrm || E'\\n'; end;
  -- F) legado sin intencion ni items sobre lineas NULL
  update sgc.detalle_salidas set cantidad_recibida=null where salida_id=s;
  inc := sgc.recepcion_aplicar_items(s, null, null);
  r := r || 'F legado -> incompleto=' || inc || E'\\n';
  raise exception 'RESULTADO%', E'\\n' || r;
end $t$`;
try { await dbQuery(env, sql); } catch (e) { console.log(String(e.message).replace(/\\\\n/g, '\n').slice(0, 1500)); }
