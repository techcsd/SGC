// scripts/diagnosticos/2026-11-08-procesos-atascados.mjs — SOLO LECTURA (regla 19: diagnóstico = SELECT)
// Calidad de datos de procesos: qué estados se acumulan, qué es viejo y sigue abierto.
//   doppler run -p amp -c prd -- node scripts/diagnosticos/2026-11-08-procesos-atascados.mjs --env prod --yes
// Salida: qa/procesos-atascados-<env>.md (gitignored).
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
import { writeFileSync, mkdirSync } from 'node:fs';

const env = await resolverEnv(process.argv.slice(2));
const q = async (sql) => {
  if (!/^\s*(with|select|show|explain)\b/i.test(sql)) throw new Error('solo lectura');
  try { return await dbQuery(env, sql); } catch (e) { return { error: String(e.message).slice(0, 300) }; }
};
const out = [`# Procesos atascados — ${env.entorno} (${env.ref}) — ${new Date().toISOString()}\n`];

// 1) Tablas con columna de estado y con alguna columna de fecha de creación.
const tablas = await q(`select c.table_name,
    max(case when c.column_name in ('created_at','creado_en','creado_el','fecha_creacion') then c.column_name end) fecha_col,
    max(case when c.column_name in ('estado','status') then c.column_name end) estado_col
  from information_schema.columns c
  join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name and t.table_type='BASE TABLE'
  where c.table_schema='sgc' and c.column_name in ('estado','status','created_at','creado_en','creado_el','fecha_creacion')
  group by c.table_name having max(case when c.column_name in ('estado','status') then 1 end)=1
  order by 1`);
if (tablas.error) { console.error(tablas.error); process.exit(1); }

for (const t of tablas) {
  const fecha = t.fecha_col;
  const sql = `select ${t.estado_col}::text estado, count(*) n${fecha ? `,
    min(${fecha})::date mas_viejo, max(${fecha})::date mas_nuevo,
    count(*) filter (where ${fecha} < now() - interval '30 days') mayores_30d` : ''}
    from sgc.${t.table_name} group by 1 order by 2 desc limit 15`;
  const rows = await q(sql);
  if (rows.error || !rows.length) continue;
  const total = rows.reduce((a, r) => a + Number(r.n), 0);
  if (total < 3) continue;
  out.push(`\n## ${t.table_name} (${total} filas)\n`);
  const cols = Object.keys(rows[0]);
  out.push(`| ${cols.join(' | ')} |`, `|${cols.map(() => '---').join('|')}|`);
  for (const r of rows) out.push(`| ${cols.map((c) => String(r[c] ?? '—')).join(' | ')} |`);
}

mkdirSync('qa', { recursive: true });
writeFileSync(`qa/procesos-atascados-${env.entorno}.md`, out.join('\n'));
console.log(`ok: ${tablas.length} tablas con estado -> qa/procesos-atascados-${env.entorno}.md`);
