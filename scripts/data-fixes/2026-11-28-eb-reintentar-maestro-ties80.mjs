// 2026-11-28 -- PROMPT-158 EB: el articulo «TIES 80CM» ya fue homologado con Odoo (ahora «TIES 80 CM», odoo_product_id 1221), pero su evento de
// alta (revision 1) quedo en `error` («no esta vinculado con Odoo») y, por la guarda de orden de odoo_v1_reclamar_eventos, bloquea la revision 2
// (`actualizar`, pendiente). Se reencola SOLO ese evento (error -> pendiente); la edge verifica el vinculo contra Odoo y lo completa. No crea nada en Odoo.
//
//   node scripts/data-fixes/2026-11-28-eb-reintentar-maestro-ties80.mjs --env prod --yes                       (SIMULACION: solo SELECT)
//   node scripts/data-fixes/2026-11-28-eb-reintentar-maestro-ties80.mjs --env prod --yes --ejecutar --ok "<texto de Xaviel>"
// Reversa (NO se ejecuta sin OK): update sgc.odoo_eventos set estado = 'error' where id = '6f08598d-c62c-4795-919a-2a4375394a15' and estado = 'pendiente';
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const ejecutar = argv.includes('--ejecutar');
const ok = flag('--ok');
const env = await resolverEnv(argv);
const sql = (q) => dbQuery(env, q);
const okSql = (ok ?? '').replace(/'/g, "''");

const ID = '6f08598d-c62c-4795-919a-2a4375394a15';
const filas = await sql(`select e.id::text, e.estado, e.agregado_id::text, a.nombre, a.odoo_product_id
  from sgc.odoo_eventos e join sgc.articulos a on a.id::text = e.agregado_id::text
  where e.id = '${ID}' and e.agregado_tipo = 'articulo' and e.estado = 'error'`);
console.log(`Entorno: ${env.entorno} · candidatos: ${JSON.stringify(filas)}`);
if (!filas.length) { console.log('Nada que reencolar (el evento ya no esta en error).'); process.exit(0); }
if (!filas[0].odoo_product_id) { console.error('ABORTA: el articulo todavia NO esta vinculado con Odoo (odoo_product_id vacio).'); process.exit(3); }
if (!ejecutar) { console.log('\nSIMULACION: no se escribio nada.'); process.exit(0); }
if (!ok || ok.trim().length < 5) { console.error('--ejecutar exige --ok "<texto del OK de Xaviel>"'); process.exit(2); }

await sql(`with u as (update sgc.odoo_eventos set estado = 'pendiente', lease_token = null, lease_hasta = null, actualizado_en = now()
    where id = '${ID}' and estado = 'error' returning id)
  insert into sgc.odoo_intentos (evento_id, procesador, lease_token, estado_resultado, resultado, error, reclamado_en)
  select id, 'eb-data-fix-2026-11-28-ties80', gen_random_uuid(), 'reintento', null,
    'Articulo ya homologado con Odoo (id 1221): reencolado. OK: ' || '${okSql}', now() from u`);
console.log('reencolado', ID);
