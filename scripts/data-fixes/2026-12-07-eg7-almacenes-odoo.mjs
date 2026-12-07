// 2026-12-07 — EG7: «los almacenes de SGC se tratan igual que en Odoo». PLAN (simulación) de lo que habría que hacer:
//   1) almacenes de Odoo que no existen en SGC (se listan: alta con decisión de Xaviel sobre obra/central),
//   2) bodegas vinculadas cuyo nombre difiere del de Odoo (renombrar al nombre de Odoo; el viejo queda en `descripcion`),
//   3) bodegas SIN vínculo con Odoo, activas, reales (no de prueba), con y sin stock → archivar (activo=false). Nunca se borra.
//
//   node scripts/data-fixes/2026-12-07-eg7-almacenes-odoo.mjs --env dev                        (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-07-eg7-almacenes-odoo.mjs --env prod --yes                 (SIMULACIÓN en prod: solo lectura)
//   node scripts/data-fixes/2026-12-07-eg7-almacenes-odoo.mjs --env prod --yes --aplicar       (ESCRIBE renombrar+archivar: solo con OK nombrado)
//
// Lee Odoo SOLO LECTURA con las credenciales de .env.local (scripts/lib/odoo-staging.mjs). Regla 19: versionado, con fecha.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
import { conectar } from '../lib/odoo-staging.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');

const odoo = await conectar({ escritura: false });
const whs = await odoo.kw('stock.warehouse', 'search_read', [[]], { fields: ['id', 'name', 'code', 'lot_stock_id'], context: { active_test: false } });
const bodegas = await dbQuery(env, `
  select b.id::text, b.nombre, b.descripcion, b.activo, coalesce(b.es_prueba, false) as es_prueba, b.odoo_warehouse_id,
         (select count(*) from sgc.stock_por_bodega s where s.bodega_id = b.id and s.cantidad > 0) as arts_con_stock,
         (select count(*) from sgc.salidas_inventario x where x.bodega_id = b.id) as salidas
    from sgc.bodegas b order by b.nombre`);

const porWh = new Map(whs.map((w) => [Number(w.id), w]));
const vinculadas = new Set(bodegas.filter((b) => b.odoo_warehouse_id).map((b) => Number(b.odoo_warehouse_id)));
const faltantes = whs.filter((w) => !vinculadas.has(Number(w.id)));
const renombrar = bodegas.filter((b) => b.odoo_warehouse_id && porWh.has(Number(b.odoo_warehouse_id)) && b.nombre.trim() !== String(porWh.get(Number(b.odoo_warehouse_id)).name).trim());
const sinVinculo = bodegas.filter((b) => !b.odoo_warehouse_id && b.activo && !b.es_prueba);

console.log(`Entorno SGC: ${env.entorno} · Odoo: ${odoo.host} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no escribe)'}`);
console.log(`\n1) Almacenes de Odoo sin bodega en SGC (${faltantes.length}) — alta manual (decidir obra / si es central):`);
for (const w of faltantes) console.log(`   · [${w.id}] ${w.code} — ${w.name}`);
console.log(`\n2) Bodegas vinculadas con nombre distinto al de Odoo (${renombrar.length}):`);
for (const b of renombrar) console.log(`   · «${b.nombre}» → «${porWh.get(Number(b.odoo_warehouse_id)).name}»`);
console.log(`\n3) Bodegas activas, reales y SIN vínculo con Odoo (${sinVinculo.length}) — candidatas a archivar:`);
for (const b of sinVinculo) console.log(`   · ${b.nombre} (stock>0: ${b.arts_con_stock} artículos · salidas: ${b.salidas})${Number(b.arts_con_stock) > 0 || Number(b.salidas) > 0 ? '  ⚠ tiene movimiento: revisar antes' : ''}`);

if (!aplicar) {
  console.log('\nSimulación terminada. --aplicar renombra (2) y archiva solo las de (3) SIN stock ni salidas. El alta (1) es manual.');
  process.exit(0);
}

const esc = (t) => String(t).replace(/'/g, "''");
const sql = ['begin;'];
for (const b of renombrar) {
  const nuevo = String(porWh.get(Number(b.odoo_warehouse_id)).name).trim();
  sql.push(`update sgc.bodegas set nombre = '${esc(nuevo)}', descripcion = concat_ws(' · ', nullif(descripcion, ''), 'Nombre anterior: ${esc(b.nombre)}') where id = '${b.id}';`);
}
const archivables = sinVinculo.filter((b) => Number(b.arts_con_stock) === 0 && Number(b.salidas) === 0);
for (const b of archivables) sql.push(`update sgc.bodegas set activo = false where id = '${b.id}';`);
sql.push('commit;');
await dbQuery(env, sql.join('\n'));
console.log(`\nRenombradas: ${renombrar.length} · archivadas: ${archivables.length} · (con movimiento, no tocadas: ${sinVinculo.length - archivables.length})`);
