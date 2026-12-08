// 2026-12-07 — EG8: justifica en lote los hallazgos del conciliador de conduces ANTERIORES al arranque con Odoo
// («A en estado cancel / no validado» de conduces de ago–oct que se cancelaron por sin_stock antes de publicar).
// Inflan «deriva > 24 h» y el Resumen del día sin ser trabajo real.
//
//   node scripts/data-fixes/2026-12-07-eg8-justificar-historicos.mjs --env dev                    (SIMULACIÓN, no escribe)
//   node scripts/data-fixes/2026-12-07-eg8-justificar-historicos.mjs --env prod --yes             (SIMULACIÓN en prod: solo lectura)
//   node scripts/data-fixes/2026-12-07-eg8-justificar-historicos.mjs --env prod --yes --aplicar   (ESCRIBE: solo con OK nombrado de Xaviel)
//   Opcional: --arranque YYYY-MM-DD  (por defecto = fecha del primer evento de conduce publicado con éxito a Odoo)
//
// Reversible: sgc.odoo_discrepancia_justificar_quitar(instancia, clave) (el conciliador lo reabre si la deriva sigue).
// Regla 19: este script vive versionado en scripts/data-fixes/ con fecha; nada de scratchpad.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const aplicar = process.argv.includes('--aplicar');
const iArr = process.argv.indexOf('--arranque');
const MOTIVO = 'Histórico anterior al arranque con Odoo (ronda EG)';

const arranque = iArr > -1
  ? process.argv[iArr + 1]
  : (await dbQuery(env, `select to_char(min(creado_en), 'YYYY-MM-DD') as d from sgc.odoo_eventos where agregado_tipo = 'salida_inventario' and estado = 'completado'`))[0]?.d;
if (!arranque) { console.error('No pude determinar la fecha de arranque; pásala con --arranque YYYY-MM-DD'); process.exit(1); }

const filas = await dbQuery(env, `
  select d.id::text, d.tipo, d.clave, d.odoo_instancia_id::text as instancia, to_char(s.fecha, 'YYYY-MM-DD') as fecha_conduce,
         s.estado as estado_conduce, d.detalle
    from sgc.odoo_discrepancias d
    join sgc.salidas_inventario s on s.id = d.salida_id
   where d.resuelta_en is null
     and d.tipo in ('picking_a_no_validado', 'picking_a_cancelado')
     and s.fecha < '${arranque}'::date
   order by s.fecha`);

console.log(`Entorno: ${env.entorno} · arranque con Odoo: ${arranque} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN (no escribe)'}`);
console.log(`Hallazgos abiertos de conduces anteriores al arranque: ${filas.length}`);
const porMes = filas.reduce((m, f) => { const k = f.fecha_conduce.slice(0, 7); m[k] = (m[k] ?? 0) + 1; return m; }, {});
console.log('Por mes del conduce:', JSON.stringify(porMes));
for (const f of filas.slice(0, 5)) console.log('  ·', f.fecha_conduce, f.estado_conduce, f.tipo, '—', f.detalle);

if (!aplicar || filas.length === 0) {
  console.log(aplicar ? 'Nada que justificar.' : '\nSimulación terminada. Para aplicar: --aplicar (en prod, solo con OK nombrado).');
  process.exit(0);
}

const ids = filas.map((f) => `'${f.id}'`).join(',');
await dbQuery(env, `
  begin;
  insert into sgc.odoo_discrepancias_justificadas (odoo_instancia_id, clave, tipo, motivo, justificada_por)
    select d.odoo_instancia_id, d.clave, d.tipo, '${MOTIVO}', null from sgc.odoo_discrepancias d where d.id in (${ids})
  on conflict (odoo_instancia_id, clave) do nothing;
  update sgc.odoo_discrepancias set resuelta_en = coalesce(resuelta_en, now()) where id in (${ids});
  commit;`);
console.log(`Justificados ${filas.length} hallazgos con el motivo «${MOTIVO}».`);
