// 2026-12-14 — EI12: unir «CUBETA de DESMOLDANTE PREMIUM» (CSD-03-013, enlazado a Odoo 1527 archivado)
// con «TANQUE DESMOLDANTE PREMIUM» (CSD-03-012, Odoo 1374 activo, existencia real) para que SGC muestre el stock real de Odoo.
//   node scripts/data-fixes/2026-12-14-ei12-unir-desmoldante.mjs --env dev --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-14-ei12-unir-desmoldante.mjs --env dev --yes --aplicar  (ESCRIBE)
// Qué hace (y qué NO):
//   1. Agrega el alias «CUBETA de DESMOLDANTE PREMIUM» al artículo CSD-03-012 (la búsqueda lo encuentra).
//   2. Mueve a CSD-03-012 solo las líneas de solicitud de material NO finalizadas que apuntan a CSD-03-013.
//   3. Desactiva CSD-03-013 (activo=false) para que nadie lo pida.
//   NO toca detalle_entradas/detalle_salidas/conteo_items/stock_*: son historia y sus triggers moverían existencias.
// Reversa: update sgc.articulos set activo=true where codigo='CSD-03-013'; delete del alias; las líneas movidas
//   se listan en la salida con su id para devolverlas (articulo_id = A).
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const FINALES = "('cancelado','cancelada','despachado','despachada','entregado','entregada','rechazado','rechazada','completado','completada','cerrado','cerrada')";

const arts = await dbQuery(env, `select id::text, codigo, nombre, activo, odoo_product_id from sgc.articulos where codigo in ('CSD-03-012','CSD-03-013')`);
const B = arts.find((a) => a.codigo === 'CSD-03-012');
const A = arts.find((a) => a.codigo === 'CSD-03-013');
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
if (!A || !B) { console.log('Falta alguno de los dos artículos en este entorno; nada que hacer.', arts); process.exit(0); }
console.log('Destino (queda):', B);
console.log('Origen (se desactiva):', A);

const alias = await dbQuery(env, `select 1 from sgc.articulo_alias where articulo_id='${B.id}' and alias_norm='cubeta de desmoldante premium'`);
const estados = await dbQuery(env, `select estado, count(*)::int n from sgc.solicitud_material_items where articulo_id='${A.id}' group by 1`);
const mover = await dbQuery(env, `select id::text, solicitud_id::text, estado, cantidad from sgc.solicitud_material_items where articulo_id='${A.id}' and lower(coalesce(estado,'')) not in ${FINALES}`);
console.log('Líneas de solicitud con el origen, por estado:', JSON.stringify(estados));
console.log(`Alias: ${alias.length ? 'ya existe' : 'se agregará'} · Líneas abiertas a mover: ${mover.length} ${JSON.stringify(mover)} · Origen activo: ${A.activo}`);
if (!aplicar) process.exit(0);

if (!alias.length) {
  await dbQuery(env, `insert into sgc.articulo_alias (articulo_id, alias, alias_norm) values ('${B.id}', 'CUBETA de DESMOLDANTE PREMIUM', 'cubeta de desmoldante premium')`);
}
if (mover.length) {
  await dbQuery(env, `update sgc.solicitud_material_items set articulo_id='${B.id}' where articulo_id='${A.id}' and lower(coalesce(estado,'')) not in ${FINALES}`);
}
await dbQuery(env, `update sgc.articulos set activo=false where id='${A.id}'`);
const fin = await dbQuery(env, `select activo from sgc.articulos where id='${A.id}'`);
console.log('Listo. Origen activo =', fin[0]?.activo);
