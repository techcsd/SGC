// 2026-12-14 — EI-H6: marca como PRUEBA la ficha «Xaviel Terrero» (vigilante) de la obra real Torre Alpha,
// que cuenta en los números de esa obra aunque es una ficha de prueba.
//   node scripts/data-fixes/2026-12-14-ei-h6-marcar-prueba.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-14-ei-h6-marcar-prueba.mjs --env prod --yes --aplicar  (ESCRIBE; requiere el OK NOMBRADO de Xaviel)
// Reversible: update sgc.personal_obra set es_prueba=false where id='f2a02462-b743-483c-a719-38fb9757ce9c'.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const ID = 'f2a02462-b743-483c-a719-38fb9757ce9c';
const filas = await dbQuery(env, `select p.id::text, p.nombre, p.apellido, p.es_prueba, py.nombre obra from sgc.personal_obra p left join sgc.proyectos py on py.id = p.proyecto_id where p.id = '${ID}'`);
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
const f = filas[0];
if (!f) { console.log('La ficha no está en este entorno; nada que hacer.'); process.exit(0); }
if (f.nombre !== 'Xaviel' || f.apellido !== 'Terrero') { console.error('No es la ficha esperada: no se toca.'); process.exit(1); }
if (f.es_prueba) { console.log('Ya estaba marcada como prueba.'); process.exit(0); }
console.log(`Se marcará como prueba: ${f.nombre} ${f.apellido} (${f.obra}).`);
if (!aplicar) process.exit(0);
await dbQuery(env, `update sgc.personal_obra set es_prueba = true, updated_at = now() where id = '${ID}' and es_prueba = false`);
console.log('Marcada como prueba.');
