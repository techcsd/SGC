// 2026-11-28 -- PROMPT-158 EB12: cancelar los eventos de outbox de conduces HISTORICOS (10-ago a 22-oct-2026) que fallaron con
// `sin_stock` el 18-nov. Son movimientos anteriores al arranque de Odoo (la apertura de stock es del 25-nov y el stock SGC de esos
// articulos ya es 0): reintentarlos descontaria en Odoo mercancia que Odoo nunca tuvo. NO se borra nada: el evento pasa a 'cancelado'
// y queda un registro en sgc.odoo_intentos. El conduce en SGC no se toca.
//
//   node scripts/data-fixes/2026-11-28-eb-cancelar-salidas-historicas.mjs --env prod --yes                       (SIMULACION: solo SELECT)
//   node scripts/data-fixes/2026-11-28-eb-cancelar-salidas-historicas.mjs --env prod --yes --ejecutar --ok "<texto de Xaviel>"
//
// Reversa (NO se ejecuta sin OK): update sgc.odoo_eventos set estado='error' where estado='cancelado' and id in (<ids del log de odoo_intentos
// con procesador 'eb-data-fix-2026-11-28'>);
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const ejecutar = argv.includes('--ejecutar');
const ok = flag('--ok');
const env = await resolverEnv(argv);
const sql = (q) => dbQuery(env, q);
const okSql = (ok ?? '').replace(/'/g, "''");

const filtro = `e.agregado_tipo = 'salida_inventario' and e.estado = 'error' and e.es_prueba = false
  and e.error ilike '%sin_stock%' and e.creado_en < '2026-11-19'
  and (e.payload->>'fecha')::date < '2026-11-01'`;
const filas = await sql(`select e.id::text, e.agregado_id::text, e.payload->>'fecha' fecha from sgc.odoo_eventos e where ${filtro} order by e.payload->>'fecha'`);
console.log(`Entorno: ${env.entorno} · candidatos: ${filas.length}`);
for (const f of filas) console.log(` - evento ${f.id} · salida ${f.agregado_id} · fecha ${f.fecha}`);

if (!ejecutar) { console.log('\nSIMULACION: no se escribio nada.'); process.exit(0); }
if (!ok || ok.trim().length < 5) { console.error('--ejecutar exige --ok "<texto del OK de Xaviel>"'); process.exit(2); }

for (const f of filas) {
  await sql(`with u as (update sgc.odoo_eventos set estado = 'cancelado', lease_token = null, lease_hasta = null, actualizado_en = now()
      where id = '${f.id}' and estado = 'error' returning id)
    insert into sgc.odoo_intentos (evento_id, procesador, lease_token, estado_resultado, resultado, error, reclamado_en)
    select id, 'eb-data-fix-2026-11-28', gen_random_uuid(), 'error', null,
      'Conduce historico anterior al arranque de Odoo (sin_stock); cancelado por EB12. OK: ' || '${okSql}', now() from u`);
  console.log(`cancelado ${f.id}`);
}
console.log('Listo.');
