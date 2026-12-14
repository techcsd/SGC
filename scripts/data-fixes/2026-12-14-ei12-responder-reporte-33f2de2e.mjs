// 2026-12-14 — EI12: responde y cierra el reporte 33f2de2e de Raykler («Error en la cantidad de los productos»).
//   node scripts/data-fixes/2026-12-14-ei12-responder-reporte-33f2de2e.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-14-ei12-responder-reporte-33f2de2e.mjs --env prod --yes --aplicar  (ESCRIBE; OK nombrado de Xaviel el 14-dic-2026)
// Reversible: update sgc.reportes_usuario set estado='abierto', respuesta_admin=null, resuelto_en=null where id='33f2de2e-a13b-4d6a-a687-36f3dc111b8d'.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const ID = '33f2de2e-a13b-4d6a-a687-36f3dc111b8d';
const RESPUESTA =
  'Revisamos tu reporte. El inventario del sistema coincide con Odoo almacén por almacén. ' +
  'Lo que viste en 0 tiene dos causas: (1) la pintura en aerosol sí existe, pero en otro almacén (Riviera Bay) y la aprobación estaba en Bodega Central; ' +
  'ahora la pantalla indica en qué otros almacenes hay existencia. (2) El artículo «CUBETA de DESMOLDANTE PREMIUM» estaba enlazado a un producto archivado en Odoo; ' +
  'Tecnología lo está corrigiendo en el catálogo. Gracias por avisar.';
const filas = await dbQuery(env, `select id::text, estado from sgc.reportes_usuario where id = '${ID}'`);
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
if (!filas[0]) { console.log('El reporte no está en este entorno; nada que hacer.'); process.exit(0); }
if (filas[0].estado === 'resuelto') { console.log('Ya estaba resuelto.'); process.exit(0); }
console.log(`Se resolverá ${ID.slice(0, 8)} (estado ${filas[0].estado}) con la respuesta:\n${RESPUESTA}`);
if (!aplicar) process.exit(0);
await dbQuery(env, `update sgc.reportes_usuario set estado = 'resuelto', resuelto_en = now(), updated_at = now(),
  respuesta_admin = '${RESPUESTA.replace(/'/g, "''")}' where id = '${ID}' and estado <> 'resuelto'`);
console.log('Resuelto.');
