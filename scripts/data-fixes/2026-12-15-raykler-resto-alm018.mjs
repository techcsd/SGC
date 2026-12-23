// 2026-12-15 (2) — Raykler, resto: ALM-018 (LENTES de SEGURIDAD TRANSPARENTE, producto Odoo archivado) → ODOO-998 (mismo nombre, activo).
// Mismo criterio que 2026-12-14-ei12-unir-desmoldante: alias del origen en el destino, líneas de solicitud NO finalizadas al destino, origen inactivo.
// NO toca historia (entradas/salidas/stock). Pares (origen → destino):
//   ALM-018 → ODOO-998. Los CSD-04-003/007/008/022, ODOO-261/514/776 NO se tocan: sin gemelo claro (decisión de Raykler).
//   node scripts/data-fixes/2026-12-15-raykler-resto-alm018.mjs --env prod --yes            (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-15-raykler-resto-alm018.mjs --env prod --yes --aplicar  (ESCRIBE)
// Reversa: update sgc.articulos set activo=true where codigo in (origenes); delete de articulo_alias con esos alias;
//   las líneas movidas se imprimen con su id (devolver articulo_id al origen).
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const PARES = [['ALM-018', 'ODOO-998']];
const FINALES = "('cancelado','cancelada','despachado','despachada','entregado','entregada','rechazado','rechazada','completado','completada','cerrado','cerrada')";
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);
for (const [co, cd] of PARES) {
  const arts = await dbQuery(env, `select id::text, codigo, nombre, activo from sgc.articulos where codigo in ('${co}','${cd}')`);
  const A = arts.find((a) => a.codigo === co), B = arts.find((a) => a.codigo === cd);
  if (!A || !B) { console.log(`- ${co} → ${cd}: falta uno, se omite`); continue; }
  const alias = await dbQuery(env, `select 1 from sgc.articulo_alias where articulo_id='${B.id}' and alias_norm=lower('${A.nombre.replace(/'/g, "''")}')`);
  const mover = await dbQuery(env, `select id::text from sgc.solicitud_material_items where articulo_id='${A.id}' and lower(coalesce(estado,'')) not in ${FINALES}`);
  console.log(`- ${co} «${A.nombre}» → ${cd} «${B.nombre}» · alias ${alias.length ? 'ya existe' : 'se agrega'} · líneas a mover ${mover.length} ${JSON.stringify(mover.map((m) => m.id))} · origen activo ${A.activo}`);
  if (!aplicar) continue;
  if (!alias.length) await dbQuery(env, `insert into sgc.articulo_alias (articulo_id, alias, alias_norm) values ('${B.id}', '${A.nombre.replace(/'/g, "''")}', lower('${A.nombre.replace(/'/g, "''")}'))`);
  if (mover.length) await dbQuery(env, `update sgc.solicitud_material_items set articulo_id='${B.id}' where articulo_id='${A.id}' and lower(coalesce(estado,'')) not in ${FINALES}`);
  await dbQuery(env, `update sgc.articulos set activo=false where id='${A.id}'`);
}
