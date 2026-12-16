// 2026-12-16 — Raykler: el almacén desactivado «Monterezzo (fusionado)» (sin vínculo a Odoo) conserva 1,860 uds en 31 artículos
// (saldo viejo, último movimiento 19-nov). Infla «Stock actual» (p. ej. CSD-01-007: SGC 1,437 vs Odoo 1,377) y el Dashboard.
// Solo pone cantidad=0 en stock_por_bodega de almacenes INACTIVOS y SIN odoo_warehouse_id. No toca movimientos/kardex.
//   node scripts/data-fixes/2026-12-16-poner-en-cero-stock-almacenes-fusionados.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-16-poner-en-cero-stock-almacenes-fusionados.mjs --env prod --yes --aplicar  (ESCRIBE)
// Reversa: el script imprime (articulo_id, bodega_id, cantidad anterior) de cada fila; restaurarlas con un update.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
const filtro = `bodega_id in (select id from sgc.bodegas where not activo and odoo_warehouse_id is null) and cantidad <> 0`;
const filas = await dbQuery(env, `select articulo_id::text, bodega_id::text, cantidad::float c from sgc.stock_por_bodega where ${filtro}`);
console.log(`Filas a poner en 0: ${filas.length} · total ${filas.reduce((a, f) => a + f.c, 0)}`);
console.log('RESPALDO (articulo_id, bodega_id, cantidad):', JSON.stringify(filas.map((f) => [f.articulo_id, f.bodega_id, f.c])));
if (aplicar) {
  const r = await dbQuery(env, `update sgc.stock_por_bodega set cantidad = 0, updated_at = now() where ${filtro} returning 1`);
  console.log('Actualizadas:', r.length);
}
