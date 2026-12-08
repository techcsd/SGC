// 2026-12-08 — EH7: descarta el reporte 0a60ae49 (duplicado exacto de e63daf12, mismo usuario, 83 s antes).
// «Ayuda herramienta para pedirle a Claude que pueda editar una orden de compra» (OC-202612-0010).
//   node scripts/data-fixes/2026-12-08-eh7-descartar-reporte-duplicado.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-08-eh7-descartar-reporte-duplicado.mjs --env prod --yes --aplicar  (ESCRIBE; OK nombrado de Xaviel el 08-dic-2026)
// Reversible: update sgc.reportes_usuario set estado='abierto', respuesta_admin=null, resuelto_en=null where id='0a60ae49-3cf1-493a-b6bf-b85952cade62'.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const ID = '0a60ae49-3cf1-493a-b6bf-b85952cade62';
const ORIGINAL = 'e63daf12-3aa2-43de-8d6f-6312a4dc8a1f';
const filas = await dbQuery(env, `select id::text, estado, asunto, descripcion from sgc.reportes_usuario where id in ('${ID}','${ORIGINAL}')`);
const dup = filas.find((f) => f.id === ID), orig = filas.find((f) => f.id === ORIGINAL);
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
if (!dup || !orig) { console.log('No están ambos reportes en este entorno; nada que hacer.'); process.exit(0); }
if (dup.asunto !== orig.asunto || dup.descripcion !== orig.descripcion) { console.error('No son idénticos: no se descarta.'); process.exit(1); }
if (dup.estado === 'descartado') { console.log('Ya estaba descartado.'); process.exit(0); }
console.log(`Se descartará ${ID.slice(0, 8)} (estado ${dup.estado}) como duplicado de ${ORIGINAL.slice(0, 8)}.`);
if (!aplicar) process.exit(0);
await dbQuery(env, `update sgc.reportes_usuario set estado='descartado', resuelto_en=now(), updated_at=now(),
  respuesta_admin='Duplicado del reporte e63daf12 (enviado dos veces). Se atiende en ese.' where id='${ID}' and estado<>'descartado'`);
console.log('Descartado.');
