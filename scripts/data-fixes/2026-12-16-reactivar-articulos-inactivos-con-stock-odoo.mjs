// 2026-12-16 — Raykler: artículos INACTIVOS en SGC cuyo producto Odoo está ACTIVO y tiene existencia real.
// Inactivos, ocultaban su stock en Artículos/Almacén. ALM-016 CHALECO MAMEY SENCILLO (Odoo 253, 429 uds en 6 almacenes) y
// OFI-001 STARLINK (Odoo 1294, 7 uds). Solo se pone activo=true; no se toca stock ni historia.
//   node scripts/data-fixes/2026-12-16-reactivar-articulos-inactivos-con-stock-odoo.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-16-reactivar-articulos-inactivos-con-stock-odoo.mjs --env prod --yes --aplicar  (ESCRIBE)
// Reversa: update sgc.articulos set activo=false where codigo in ('ALM-016','OFI-001');
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const CODIGOS = ['ALM-016', 'OFI-001'];
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
const filas = await dbQuery(env, `select codigo, nombre, activo, odoo_product_id from sgc.articulos where codigo in (${CODIGOS.map((c) => `'${c}'`).join(',')})`);
for (const f of filas) console.log(`- ${f.codigo} «${f.nombre}» · activo ${f.activo} · Odoo ${f.odoo_product_id}`);
if (aplicar) {
  const r = await dbQuery(env, `update sgc.articulos set activo=true where codigo in (${CODIGOS.map((c) => `'${c}'`).join(',')}) and not activo returning codigo`);
  console.log('Reactivados:', JSON.stringify(r.map((x) => x.codigo)));
}
