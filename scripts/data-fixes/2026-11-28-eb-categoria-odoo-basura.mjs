// 2026-11-28 -- PROMPT-158 EB: la categoria de inventario «Odoo» (id 33, creada el 26-nov) NO existe en Odoo (fuente de verdad, verificado
// solo lectura), no tiene articulos ni subcategorias y su evento del outbox falla con «no esta vinculado con Odoo». Es basura: se archiva
// (activo=false, no se borra) y se cancela su evento. Si algun trigger encola un evento nuevo por el archivado, tambien se cancela.
//
//   node scripts/data-fixes/2026-11-28-eb-categoria-odoo-basura.mjs --env prod --yes                       (SIMULACION: solo SELECT)
//   node scripts/data-fixes/2026-11-28-eb-categoria-odoo-basura.mjs --env prod --yes --ejecutar --ok "<texto de Xaviel>"
//
// Reversa (NO se ejecuta sin OK): update sgc.categorias_inventario set activo = true where id = 33;
//   update sgc.odoo_eventos set estado = 'error' where agregado_tipo = 'categoria_inventario' and agregado_id = '33' and estado = 'cancelado';
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const argv = process.argv.slice(2);
const flag = (n) => { const i = argv.indexOf(n); return i >= 0 ? argv[i + 1] : null; };
const ejecutar = argv.includes('--ejecutar');
const ok = flag('--ok');
const env = await resolverEnv(argv);
const sql = (q) => dbQuery(env, q);
const okSql = (ok ?? '').replace(/'/g, "''");

const cat = await sql(`select c.id, c.nombre, c.activo, c.odoo_id,
  (select count(*) from sgc.articulos a where a.categoria_id = c.id) arts,
  (select count(*) from sgc.categorias_inventario h where h.padre_id = c.id) hijas
  from sgc.categorias_inventario c where c.id = 33 and c.nombre = 'Odoo'`);
const evs = await sql(`select id::text, estado from sgc.odoo_eventos where agregado_tipo = 'categoria_inventario' and agregado_id = '33' and estado <> 'completado'`);
console.log(`Entorno: ${env.entorno} · categoria: ${JSON.stringify(cat)} · eventos abiertos: ${JSON.stringify(evs)}`);
if (!cat.length) { console.log('No hay categoria «Odoo» id 33: nada que hacer.'); process.exit(0); }
if (Number(cat[0].arts) > 0 || Number(cat[0].hijas) > 0 || cat[0].odoo_id) { console.error('ABORTA: la categoria tiene articulos, hijas o vinculo con Odoo.'); process.exit(3); }
if (!ejecutar) { console.log('\nSIMULACION: no se escribio nada.'); process.exit(0); }
if (!ok || ok.trim().length < 5) { console.error('--ejecutar exige --ok "<texto del OK de Xaviel>"'); process.exit(2); }

await sql(`update sgc.categorias_inventario set activo = false where id = 33 and nombre = 'Odoo' and activo`);
console.log('categoria 33 archivada');
const abiertos = await sql(`select id::text from sgc.odoo_eventos where agregado_tipo = 'categoria_inventario' and agregado_id = '33' and estado in ('error','pendiente','reintento')`);
for (const e of abiertos) {
  await sql(`with u as (update sgc.odoo_eventos set estado = 'cancelado', lease_token = null, lease_hasta = null, actualizado_en = now()
      where id = '${e.id}' and estado in ('error','pendiente','reintento') returning id)
    insert into sgc.odoo_intentos (evento_id, procesador, lease_token, estado_resultado, resultado, error, reclamado_en)
    select id, 'eb-data-fix-2026-11-28-cat', gen_random_uuid(), 'error', null,
      'Categoria «Odoo» inexistente en Odoo y sin articulos: archivada y evento cancelado. OK: ' || '${okSql}', now() from u`);
  console.log(`cancelado ${e.id}`);
}
console.log('Listo.');
