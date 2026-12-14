// 2026-12-14 — EI-H2: marca como RETIRADO el listener de WhatsApp de DEV (G16_X, sin latido desde el 08-nov),
// que generaba ~100 alertas/día. SOLO dev (en prod ese equipo es el real y no se toca).
//   node scripts/data-fixes/2026-12-14-ei-h2-retirar-listener-dev.mjs --env dev            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-14-ei-h2-retirar-listener-dev.mjs --env dev --aplicar  (ESCRIBE en dev)
// Requiere la migración sql/2026-12-14-ei11-alertas-listener.sql. Reversible: update sgc.wa_listener_estado set retirado=false.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
if (env.entorno !== 'dev') { console.error('Este arreglo es SOLO para dev.'); process.exit(1); }
const aplicar = process.argv.includes('--aplicar');
const filas = await dbQuery(env, `select host, estado, ultimo_latido_en, retirado from sgc.wa_listener_estado`);
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
console.log(filas);
const objetivo = filas.filter((f) => !f.retirado && (Date.now() - new Date(f.ultimo_latido_en).getTime()) > 7 * 24 * 3600 * 1000);
console.log(`Se retirarán ${objetivo.length} equipo(s) sin latido hace más de 7 días.`);
if (!aplicar || !objetivo.length) process.exit(0);
for (const f of objetivo) await dbQuery(env, `update sgc.wa_listener_estado set retirado = true where host = '${String(f.host).replace(/'/g, "''")}'`);
console.log('Listo.');
