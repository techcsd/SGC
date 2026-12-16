// 2026-12-16 — EJ2 (ronda 16-dic): las skills PUBLICADAS que no tienen archivo (ni fila en claude_skill_versiones) no se pueden descargar.
// Causa confirmada en F0: en PROD las 6 skills de arranque están publicadas pero sin versión ni archivo en el bucket `claude-skills`
// (dev sí los tiene: el data-fix 2026-11-10-dm1 se corrió allí). Este script toma el texto de dev (`contenido_texto`) y, SOLO para
// las skills publicadas del entorno destino que no tengan versión vigente, sube `<owner>/<slug>/SKILL.md` y crea la fila de versión.
//
//   node scripts/data-fixes/2026-12-16-ej2-skills-archivos.mjs --env dev                       (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-16-ej2-skills-archivos.mjs --env prod --yes                (SIMULACIÓN)
//   node scripts/data-fixes/2026-12-16-ej2-skills-archivos.mjs --env prod --yes --aplicar      (ESCRIBE — requiere OK nombrado de Xaviel)
// Reversa: delete de las filas creadas (`notas = 'EJ2 data-fix'`) y de sus objetos en el bucket.
import '../lib/load-env.mjs';
import { resolverEnv, dbQuery } from '../lib/entorno.mjs';
import { createHash } from 'node:crypto';

const argv = process.argv.slice(2);
const aplicar = argv.includes('--aplicar');
const env = await resolverEnv(argv);
const fuente = env.entorno === 'dev' ? env : await resolverEnv(['--env', 'dev']); // el texto sale de dev
console.log(`Entorno: ${env.entorno} · ${aplicar ? 'APLICANDO' : 'SIMULACIÓN'} · texto desde ${fuente.entorno}`);

const faltan = await dbQuery(env, `
  select s.id, s.slug, s.owner_id, s.version_actual from sgc.claude_skills s
   where s.estado = 'publicada'
     and not exists (select 1 from sgc.claude_skill_versiones v where v.skill_id = s.id and v.version = s.version_actual)
   order by s.slug`);
console.log(`Skills publicadas sin archivo: ${faltan.length}`);
if (!faltan.length) process.exit(0);

async function subir(path, bytes) {
  const res = await fetch(`${env.url}/storage/v1/object/claude-skills/${path}`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${env.serviceKey}`, 'Content-Type': 'text/markdown', 'x-upsert': 'true' },
    body: bytes,
  });
  if (!res.ok) throw new Error(`upload ${path}: ${res.status} ${await res.text()}`);
}

for (const s of faltan) {
  const [src] = await dbQuery(fuente, `
    select v.contenido_texto from sgc.claude_skills k join sgc.claude_skill_versiones v on v.skill_id = k.id and v.version = k.version_actual
     where k.slug = '${s.slug}' limit 1`);
  const texto = src?.contenido_texto;
  if (!texto) { console.log(`(sin texto en ${fuente.entorno}) ${s.slug} — se omite; hay que escribirla a mano.`); continue; }
  const bytes = Buffer.from(texto, 'utf8');
  const path = `${s.owner_id}/${s.slug}/SKILL.md`;
  console.log(`${aplicar ? '→' : '(simula)'} ${s.slug}  ${path}  ${bytes.length} bytes`);
  if (!aplicar) continue;
  if (!env.serviceKey) throw new Error(`falta SUPABASE_SERVICE_ROLE_KEY_${env.entorno.toUpperCase()} en .env.local`);
  await subir(path, bytes);
  const sha256 = createHash('sha256').update(bytes).digest('hex');
  await dbQuery(env, `
    insert into sgc.claude_skill_versiones (skill_id, version, storage_path, tamano_bytes, sha256, notas, contenido_texto)
    values ('${s.id}', ${s.version_actual}, '${path}', ${bytes.length}, '${sha256}', 'EJ2 data-fix', '${texto.replace(/'/g, "''")}')
    on conflict (skill_id, version) do update set storage_path = excluded.storage_path, tamano_bytes = excluded.tamano_bytes, sha256 = excluded.sha256, contenido_texto = excluded.contenido_texto`);
}
console.log(aplicar ? 'Listo.' : 'Simulación terminada: repite con --aplicar para escribir.');
