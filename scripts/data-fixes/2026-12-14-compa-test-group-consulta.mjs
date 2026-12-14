// 2026-12-14 — Compa: pasa el grupo «Test group» de modo `memoria` (solo escucha) a `consulta` (contesta cuando lo mencionan),
// para poder probar de punta a punta que Compa responde en un grupo. Los mensajes «@Compa hola» de Xaviel SÍ llegaron (menciona_bot=true)
// pero en `memoria` no se contesta por diseño (wa-ingest handleConsultaGrupo).
//   node scripts/data-fixes/2026-12-14-compa-test-group-consulta.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-14-compa-test-group-consulta.mjs --env prod --yes --aplicar  (ESCRIBE)
// Reversa: update sgc.wa_grupos set modo='memoria' where nombre='Test group';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const filas = await dbQuery(env, `select jid, nombre, modo from sgc.wa_grupos where nombre = 'Test group'`);
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
if (filas.length !== 1) { console.log(`Se esperaba 1 grupo «Test group» y hay ${filas.length}; nada que hacer.`); process.exit(0); }
console.log('Grupo:', filas[0]);
if (filas[0].modo === 'consulta') { console.log('Ya está en consulta.'); process.exit(0); }
console.log("Pasará de '" + filas[0].modo + "' a 'consulta'.");
if (!aplicar) process.exit(0);
await dbQuery(env, `update sgc.wa_grupos set modo = 'consulta', actualizado_en = now() where jid = '${String(filas[0].jid).replace(/'/g, "''")}'`);
console.log('Listo.');
