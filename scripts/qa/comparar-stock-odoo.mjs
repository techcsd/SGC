// EH6 — compara stock SGC (stock_por_bodega) contra stock.quant de Odoo, por almacén vinculado y artículo. SOLO LECTURA.
//   node scripts/qa/comparar-stock-odoo.mjs --env dev            (Odoo = staging de .env.local SGC_INTEGRATION_ODOO_*)
// Salida: qa/eh6-comparacion-stock-<env>-<fecha>.csv con la causa probable de cada diferencia.
// Con --env prod usa el Odoo REAL (URL de SGC_INTEGRATION_ODOO_URL, base ODOO_DB_PROD de .env.local). Solo lectura (SELECT + search_read).
import { writeFileSync, mkdirSync } from 'node:fs';
import { resolverEnv } from '../lib/entorno.mjs';
import { consulta } from '../lib/dbq-dev.mjs';
import { conectar } from '../lib/odoo-staging.mjs';

const env = await resolverEnv(process.argv.slice(2));
if (env.entorno === 'prod') process.env.SGC_INTEGRATION_ODOO_DB = process.env.ODOO_DB_PROD;
const { kw } = await conectar();
const bodegas = await consulta(env, `select id::text, nombre, codigo_odoo, odoo_warehouse_id from sgc.bodegas where activo and odoo_warehouse_id is not null and not coalesce(es_prueba,false)`);
const filas = [['almacen', 'codigo', 'articulo_sgc', 'odoo_product_id', 'sgc', 'odoo', 'causa']];
let difs = 0;
for (const b of bodegas) {
  const wh = (await kw('stock.warehouse', 'read', [[Number(b.odoo_warehouse_id)]], { fields: ['lot_stock_id'] }))[0];
  const quants = await kw('stock.quant', 'search_read', [[['location_id', 'child_of', wh.lot_stock_id[0]], ['location_id.usage', '=', 'internal']]], { fields: ['product_id', 'quantity'], limit: 20000 });
  const odoo = new Map();
  for (const q of quants) odoo.set(q.product_id[0], (odoo.get(q.product_id[0]) ?? 0) + q.quantity);
  const sgc = await consulta(env, `select a.nombre, a.odoo_product_id, s.cantidad from sgc.stock_por_bodega s join sgc.articulos a on a.id = s.articulo_id where s.bodega_id = '${b.id}'`);
  const vistos = new Set();
  for (const r of sgc) {
    const pid = r.odoo_product_id ? Number(r.odoo_product_id) : null;
    const o = pid ? (odoo.get(pid) ?? 0) : null; vistos.add(pid);
    const a = Number(r.cantidad);
    if (pid === null) { if (a > 0) { filas.push([b.nombre, b.codigo_odoo, r.nombre, '', a, '', 'artículo sin homologar con Odoo']); difs++; } continue; }
    if (Math.abs(a - o) > 0.0001) { difs++; filas.push([b.nombre, b.codigo_odoo, r.nombre, pid, a, o, o < 0 ? 'negativo en Odoo convertido a 0' : a === 0 ? 'sin proyección / atraso' : 'diferencia de cantidad (ubicación hija o atraso)']); }
  }
  for (const [pid, q] of odoo) if (!vistos.has(pid) && q !== 0) { difs++; filas.push([b.nombre, b.codigo_odoo, '(sin fila en SGC)', pid, 0, q, 'producto de Odoo sin artículo SGC vinculado']); }
}
mkdirSync('qa', { recursive: true });
const archivo = `qa/eh6-comparacion-stock-${env.entorno}-${new Date().toISOString().slice(0, 10)}.csv`;
writeFileSync(archivo, filas.map((f) => f.map((c) => `"${String(c).replace(/"/g, '""')}"`).join(',')).join('\n'));
console.log(`Almacenes comparados: ${bodegas.length} · diferencias: ${difs} · ${archivo}`);
