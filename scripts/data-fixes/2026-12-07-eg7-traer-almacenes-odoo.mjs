// 2026-12-07 — EG7: trae a SGC los almacenes de Odoo que no tienen bodega (los 8: CSJ, IMPRS, CITY2, DELMA, RM, COSMO, MCC, OF VC).
// Odoo manda: nombre, código, almacén y ubicación de stock salen de Odoo (SOLO LECTURA sobre Odoo). En SGC se crea la bodega
// vinculada (sin obra: se enlaza después), su ubicación principal y el corte «fuente Odoo» para que el stock se proyecte solo.
// Idempotente: salta lo que ya existe (por odoo_warehouse_id). Nunca borra.
//
//   node scripts/data-fixes/2026-12-07-eg7-traer-almacenes-odoo.mjs --env dev                   (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-07-eg7-traer-almacenes-odoo.mjs --env prod --yes --aplicar  (ESCRIBE)
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
import { conectar } from '../lib/odoo-staging.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const esc = (t) => String(t ?? '').replace(/'/g, "''");

const odoo = await conectar({ escritura: false });
const whs = await odoo.kw('stock.warehouse', 'search_read', [[]], { fields: ['id', 'code', 'name', 'lot_stock_id', 'company_id'], context: { active_test: false } });
const locs = await odoo.kw('stock.location', 'search_read', [[['id', 'in', whs.map((w) => w.lot_stock_id[0])]]], { fields: ['id', 'name', 'complete_name'] });
const locPor = new Map(locs.map((l) => [l.id, l]));

const base = (await dbQuery(env, `select odoo_instancia_id::text i, odoo_compania_id c from sgc.bodegas where odoo_instancia_id is not null limit 1`))[0];
const vinculados = new Set((await dbQuery(env, `select odoo_warehouse_id from sgc.bodegas where odoo_warehouse_id is not null`)).map((r) => Number(r.odoo_warehouse_id)));
const faltan = whs.filter((w) => !vinculados.has(Number(w.id)));

console.log(`Entorno: ${env.entorno} · Odoo: ${odoo.host} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no escribe)'}`);
console.log(`Almacenes de Odoo sin bodega en SGC: ${faltan.length}`);
for (const w of faltan) console.log(`  · [${w.id}] ${w.code} — ${w.name} · ubicación ${locPor.get(w.lot_stock_id[0])?.complete_name}`);
if (!aplicar || !faltan.length) process.exit(0);

const sql = ['begin;', "select set_config('sgc.odoo_importando', 'true', true);"];
for (const w of faltan) {
  const loc = locPor.get(w.lot_stock_id[0]);
  sql.push(`
    with b as (
      insert into sgc.bodegas (nombre, activo, es_central, codigo_odoo, codigo_odoo_raw, odoo_instancia_id, odoo_compania_id, odoo_warehouse_id, odoo_location_id)
      values ('${esc(w.name)}', true, false, '${esc(String(w.code).replace(/\s+/g, ''))}', '${esc(w.code)}', '${base.i}', ${Number(base.c ?? 1)}, ${Number(w.id)}, ${Number(w.lot_stock_id[0])})
      returning id)
    , u as (
      insert into sgc.bodega_ubicaciones (bodega_id, odoo_location_id, padre_id, nombre, ruta, principal, activa)
      select id, ${Number(w.lot_stock_id[0])}, null, '${esc(loc?.name ?? 'Existencias')}', '${esc(loc?.complete_name ?? w.code + '/Existencias')}', true, true from b
      on conflict do nothing returning 1)
    insert into sgc.odoo_corte_bodega (bodega_id, fecha_corte, apertura_hecha, fuente_odoo, apertura_resultado)
    select id, current_date, true, true, '{"modo":"odoo_manda","nota":"Almacén traído de Odoo (EG7); SGC se alinea a Odoo"}'::jsonb from b;`);
}
sql.push('commit;');
await dbQuery(env, sql.join('\n'));
const r = await dbQuery(env, `select b.nombre, b.codigo_odoo, (select count(*) from sgc.bodega_ubicaciones u where u.bodega_id=b.id) ubic, c.fuente_odoo from sgc.bodegas b left join sgc.odoo_corte_bodega c on c.bodega_id=b.id where b.odoo_warehouse_id in (${faltan.map((w) => Number(w.id)).join(',')}) order by b.nombre`);
console.log('Creadas:'); for (const x of r) console.log('  ·', x.nombre, x.codigo_odoo, 'ubicaciones:', x.ubic, 'fuente_odoo:', x.fuente_odoo);
