// 2026-11-30 — EC (pendiente de #372): SIMULACIÓN (solo lectura) de las salidas históricas en `entregado_incompleto`
// cuyas líneas quedaron con cantidad_recibida NULL (nadie la capturó). Diagnóstico de #372: 156 de 160 eran por eso.
//
//   node scripts/data-fixes/2026-11-30-ec-recepcion-historicas-nulas.mjs --env prod --yes
//
// NO ESCRIBE NADA. Decisión de OPERACIÓN, no técnica (docs/DISENO-RECEPCION-POR-EXCEPCION.md): «nunca se infiere del silencio».
// Pasar estas salidas a `entregado` solo procede si operación confirma, conduce por conduce, que llegaron completas; además cada
// UPDATE de una salida encola una revisión en el outbox de Odoo (trigger odoo_v1_capturar_evento_documento), así que corregirlas
// movería el paso B en Odoo. Este script entrega la LISTA que operación necesita para decidir.
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';

const env = await resolverEnv(process.argv.slice(2));
const q = (s) => dbQuery(env, `begin read only; ${s}`);

const filas = await q(`
  select s.id::text, to_char(s.fecha, 'YYYY-MM') as mes, coalesce(p.nombre, '(sin obra)') as obra,
         coalesce(b.nombre, '(sin bodega)') as bodega, s.odoo_sync_estado,
         count(d.*) as lineas,
         count(d.*) filter (where d.cantidad_recibida is null) as lineas_nulas,
         count(d.*) filter (where d.cantidad_recibida is not null and d.cantidad_recibida < d.cantidad) as lineas_con_faltante_real
    from sgc.salidas_inventario s
    join sgc.detalle_salidas d on d.salida_id = s.id
    left join sgc.proyectos p on p.id = s.proyecto_id
    left join sgc.bodegas b on b.id = s.bodega_id
   where s.estado = 'entregado_incompleto' and coalesce(s.es_prueba, false) = false
   group by s.id, s.fecha, p.nombre, b.nombre, s.odoo_sync_estado
   order by s.fecha`);

const soloNulas = filas.filter((f) => Number(f.lineas_nulas) > 0 && Number(f.lineas_con_faltante_real) === 0);
const mixtas = filas.filter((f) => Number(f.lineas_nulas) > 0 && Number(f.lineas_con_faltante_real) > 0);
const reales = filas.filter((f) => Number(f.lineas_nulas) === 0);

const por = (arr, k) => Object.entries(arr.reduce((m, f) => ((m[f[k]] = (m[f[k]] ?? 0) + 1), m), {})).sort((a, b) => b[1] - a[1]);
console.log(`Entorno: ${env.entorno} · SOLO LECTURA`);
console.log(`Salidas reales en entregado_incompleto: ${filas.length}`);
console.log(`  · solo líneas NULL (candidatas a confirmar con operación): ${soloNulas.length}`);
console.log(`  · NULL + faltante real en otra línea (revisar a mano):     ${mixtas.length}`);
console.log(`  · faltante real sin NULL (no se tocan):                    ${reales.length}`);
console.log('Candidatas por mes:', JSON.stringify(por(soloNulas, 'mes')));
console.log('Candidatas por obra (top 10):', JSON.stringify(por(soloNulas, 'obra').slice(0, 10)));
console.log('Candidatas por estado de sync con Odoo:', JSON.stringify(por(soloNulas, 'odoo_sync_estado')));
