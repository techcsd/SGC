// 2026-12-16 — EJ6 (ronda 16-dic): carga las 4 plantillas legales 2026 (los .docx de Sonia/Legal) como plantillas del SGC con
// su mapeo de espacios `____` → variable del sistema, y las deja predeterminadas de su categoría:
//   contrato_obra · descargo_csd · descargo_maestro · carta_renuncia
// Los .docx viven en el repo: assets/legal-plantillas/2026/  (el mapeo de cada espacio, en huecos.json).
// NO borra ni cambia «Contrato de Trabajo (tiempo indefinido)» ni ninguna otra plantilla existente.
//
//   node scripts/data-fixes/2026-12-16-ej6-plantillas-legales.mjs --env dev                       (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-16-ej6-plantillas-legales.mjs --env dev --aplicar             (ESCRIBE en dev)
//   node scripts/data-fixes/2026-12-16-ej6-plantillas-legales.mjs --env prod --yes                (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-16-ej6-plantillas-legales.mjs --env prod --yes --aplicar      (ESCRIBE en prod — requiere OK nombrado de Xaviel)
// Reversa: delete from sgc.plantillas_documento where categoria in ('contrato_obra','descargo_csd','descargo_maestro','carta_renuncia')
//          and nombre like '%(2026)'; y borrar los objetos `ej6-*` del bucket plantillas-docx.
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import mammoth from 'mammoth';

const argv = process.argv.slice(2);
const aplicar = argv.includes('--aplicar');
const env = await resolverEnv(argv);
const DIR = join(dirname(fileURLToPath(import.meta.url)), '..', '..', 'assets', 'legal-plantillas', '2026');
const MAPA = JSON.parse(readFileSync(join(DIR, 'huecos.json'), 'utf8'));
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'}`);

const humanizar = (k) => k.replace(/_/g, ' ').replace(/^./, (c) => c.toUpperCase());
const sq = (s) => String(s).replace(/'/g, "''");

for (const [categoria, def] of Object.entries(MAPA)) {
  const ruta = join(DIR, def.archivo);
  const buf = readFileSync(ruta);
  // HTML de vista previa: cada `____` pasa a {{clave}} (o se queda la raya si la clave está vacía), en el mismo orden que el .docx.
  let html = (await mammoth.convertToHtml({ buffer: buf })).value;
  let n = 0;
  html = html.replace(/_{3,}/g, (m) => { const k = def.huecos[n++]; return k ? `{{${k}}}` : m; });
  if (n !== def.huecos.length) {
    console.error(`🔴 ${def.archivo}: el Word tiene ${n} espacios y el mapa ${def.huecos.length}. No se carga.`);
    process.exitCode = 1;
    continue;
  }
  const claves = [...new Set(def.huecos.filter(Boolean))];
  const campos = claves.map((k) => ({ key: k, label: humanizar(k), tipo: /fecha/.test(k) ? 'texto' : 'texto' }));

  const [existe] = await dbQuery(env, `select id from sgc.plantillas_documento where categoria='${categoria}' and nombre='${sq(def.nombre)}' limit 1`);
  if (existe) { console.log(`= ya existe: ${def.nombre} (${categoria}) — se omite.`); continue; }
  console.log(`${aplicar ? '→' : '(simula)'} ${def.nombre} · ${categoria} · ${n} espacios · ${claves.length} variables`);
  if (!aplicar) continue;
  if (!env.serviceKey) throw new Error(`falta SUPABASE_SERVICE_ROLE_KEY_${env.entorno.toUpperCase()} en .env.local`);

  const docxPath = `ej6-${categoria}-2026.docx`;
  const up = await fetch(`${env.url}/storage/v1/object/plantillas-docx/${docxPath}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'application/vnd.openxmlformats-officedocument.wordprocessingml.document', 'x-upsert': 'true' },
    body: buf,
  });
  if (!up.ok) throw new Error(`upload ${docxPath}: ${up.status} ${await up.text()}`);

  await dbQuery(env, `
    update sgc.plantillas_documento set es_default = false where categoria = '${categoria}' and es_default;
    insert into sgc.plantillas_documento (nombre, categoria, contenido_html, campos, origen, activo, docx_path, es_default, huecos, version)
    values ('${sq(def.nombre)}', '${categoria}', '${sq(html)}', '${sq(JSON.stringify(campos))}'::jsonb, 'usuario', true, '${docxPath}', true, '${sq(JSON.stringify(def.huecos))}'::jsonb, 1)`);
}
console.log(aplicar ? 'Listo. Sonia (Legal) debe aprobar las 4 plantillas antes de usarlas con trabajadores reales.' : 'Simulación terminada: repite con --aplicar para escribir.');
