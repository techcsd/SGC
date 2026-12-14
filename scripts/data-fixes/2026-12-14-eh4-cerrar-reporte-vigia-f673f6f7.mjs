// 2026-12-14 — EI-H4: cierra el reporte automático de Vigía f673f6f7 («Error repetido detectado por Vigía: other», timeout x9).
//   node scripts/data-fixes/2026-12-14-eh4-cerrar-reporte-vigia-f673f6f7.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-14-eh4-cerrar-reporte-vigia-f673f6f7.mjs --env prod --yes --aplicar  (ESCRIBE; OK nombrado de Xaviel el 14-dic-2026)
// Diagnóstico (solo lectura): ráfaga única el 11-dic 15:05–16:47 UTC, 37 `timeout` (12 s, causa sin_senal) de 11 usuarios en 12 rutas; antes y después ≈0.
// Reversible: update sgc.reportes_usuario set estado='abierto', respuesta_admin=null, resuelto_en=null where id='f673f6f7-6041-4a8d-9e94-4e35bd0d36ae'.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const ID = 'f673f6f7-6041-4a8d-9e94-4e35bd0d36ae';
const RESPUESTA =
  'Diagnosticado: fue una ráfaga única el 11-dic entre las 15:05 y las 16:47 UTC (37 tiempos de espera de 12 s, clasificados «sin señal», de 11 usuarios en 12 pantallas distintas). ' +
  'Antes y después no se repitió, por lo que corresponde a una caída momentánea de conectividad y no a un error del código. Se cierra; si vuelve a aparecer, Vigía abrirá otro reporte.';
const filas = await dbQuery(env, `select id::text, estado from sgc.reportes_usuario where id = '${ID}'`);
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
if (!filas[0]) { console.log('El reporte no está en este entorno; nada que hacer.'); process.exit(0); }
if (filas[0].estado === 'resuelto') { console.log('Ya estaba resuelto.'); process.exit(0); }
console.log(`Se resolverá ${ID.slice(0, 8)} (estado ${filas[0].estado}) con la respuesta:\n${RESPUESTA}`);
if (!aplicar) process.exit(0);
await dbQuery(env, `update sgc.reportes_usuario set estado = 'resuelto', resuelto_en = now(), updated_at = now(),
  respuesta_admin = '${RESPUESTA.replace(/'/g, "''")}' where id = '${ID}' and estado <> 'resuelto'`);
console.log('Resuelto.');
