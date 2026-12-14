// 2026-11-30 — EC3 (#204): justifica en prod los hallazgos abiertos del conciliador cuya causa confirmó Xaviel (OK nombrado 30-nov):
//   · 17 «fuera_de_canal»: 11 detectados el 22-nov (pickings 896-955, intervención manual) + 6 (985-990) que son los mismos traslados de prueba.
//   · 6 «picking_huerfano» (985-990) = pruebas en vivo de #374 (traslados SGC-TRAS-…) del 30-nov.
// Usa el RPC sgc.odoo_discrepancia_justificar (reversible con odoo_discrepancia_justificar_quitar) como el usuario de Xaviel.
//   node scripts/data-fixes/2026-11-30-ec3-justificar-17-fuera-de-canal-y-6-huerfanos.mjs --env prod --yes              (simulación)
//   node scripts/data-fixes/2026-11-30-ec3-justificar-17-fuera-de-canal-y-6-huerfanos.mjs --env prod --yes --aplicar    (aplica)
// Aborta si los conteos no son exactamente 17 y 6 (los datos cambiaron: volver a confirmar).
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const UID = '4b19cc4b-3dbe-40dc-8631-ef489cad0f45'; // Xaviel Terrero (Administrador, Developer)
const PRUEBA = 'Pruebas en vivo de traslados #374 (SGC-TRAS-…) hechas el 29/30-nov; confirmado por Xaviel el 30-nov, sin impacto en inventario real.';
const M = {
  fuera_de_canal: 'Picking tocado a mano en Odoo el 22-nov (intervención manual de Tecnología); causa confirmada por Xaviel el 30-nov, no es deriva del flujo.',
  picking_huerfano: 'Pruebas en vivo de traslados #374 (SGC-TRAS-…) hechas el 30-nov; confirmado por Xaviel, sin impacto en inventario real.',
};
const filas = await dbQuery(env, `begin read only; select id::text, tipo, clave, picking_id::int as picking_id from sgc.odoo_discrepancias
  where resuelta_en is null and tipo in ('fuera_de_canal','picking_huerfano') order by tipo, picking_id`);
const n = (t) => filas.filter((f) => f.tipo === t).length;
console.log(`Entorno ${env.entorno}: fuera_de_canal=${n('fuera_de_canal')} picking_huerfano=${n('picking_huerfano')}`);
console.log(filas.map((f) => `${f.tipo} ${f.clave}`).join('\n'));
if (n('fuera_de_canal') !== 17 || n('picking_huerfano') !== 6) { console.error('Conteos distintos de 17/6: ABORTO.'); process.exit(2); }
if (!aplicar) { console.log('Simulación: nada escrito. Agrega --aplicar.'); process.exit(0); }
const sql = `begin; set local role authenticated; select set_config('request.jwt.claims', '{"sub":"${UID}","role":"authenticated"}', true);\n` +
  filas.map((f) => `select sgc.odoo_discrepancia_justificar('${f.id}'::uuid, '${(f.picking_id >= 985 ? PRUEBA : M[f.tipo]).replace(/'/g, "''")}');`).join('\n') + '\ncommit;';
await dbQuery(env, sql);
const r = await dbQuery(env, `begin read only; select (select count(*) from sgc.odoo_discrepancias_justificadas) as justificadas,
  (select count(*) from sgc.odoo_discrepancias where resuelta_en is null) as abiertas`);
console.log('Resultado:', JSON.stringify(r));
