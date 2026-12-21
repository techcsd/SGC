// audit-sin-sobrecargas.mjs — EL-H2 — guardián contra sobrecargas de funciones de `sgc` llamadas desde el front.
//
// Tercera vez que pasa (CH1/CG2, DI4b, EL3.1): una migración vieja se aplica DESPUÉS y resucita una firma anterior; PostgREST
// responde «Could not choose the best candidate function» y la pantalla deja de funcionar. Este guardián falla si alguna
// función de `sgc` que el front (src/ de la web y, si está al lado, csd-app/src) llama con `.rpc('nombre', …)` tiene MÁS DE
// UNA versión en la base del entorno. Solo lectura. Excepciones a propósito: scripts/sin-sobrecargas.excepciones.json
// ({ "nombre_funcion": "motivo" }).
//
//   node scripts/audit-sin-sobrecargas.mjs --env dev|prod [--yes]
import './lib/load-env.mjs';
import { resolverEnv, dbQuery } from './lib/entorno.mjs';
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');

function* archivosTs(dir) {
  for (const n of readdirSync(dir)) {
    if (n === 'node_modules' || n.startsWith('.')) continue;
    const p = join(dir, n);
    const st = statSync(p);
    if (st.isDirectory()) yield* archivosTs(p);
    else if (n.endsWith('.ts') && !n.endsWith('.spec.ts') && !n.endsWith('.d.ts')) yield p;
  }
}

export function rpcsLlamadas(dirs) {
  const set = new Set();
  const re = /\.rpc\(\s*['"]([a-z][a-z0-9_]*)['"]/g;
  for (const d of dirs) {
    if (!existsSync(d)) continue;
    for (const f of archivosTs(d)) {
      const txt = readFileSync(f, 'utf8');
      let m;
      while ((m = re.exec(txt))) set.add(m[1]);
    }
  }
  return set;
}

if (import.meta.url === `file://${process.argv[1].replace(/\\/g, '/')}` || process.argv[1]?.endsWith('audit-sin-sobrecargas.mjs')) {
  const env = await resolverEnv(process.argv.slice(2));
  const dirs = [join(ROOT, 'src')];
  const csd = [process.env.CSD_APP_DIR, join(ROOT, '..', 'csd-app'), join(ROOT, '..', '..', 'dev2', 'csd-app')].find((d) => d && existsSync(join(d, 'src')));
  if (csd) dirs.push(join(csd, 'src'));
  const excepciones = JSON.parse(readFileSync(join(ROOT, 'scripts', 'sin-sobrecargas.excepciones.json'), 'utf8'));
  const llamadas = rpcsLlamadas(dirs);
  // Ambigua = existe una versión grande cuyos parámetros OBLIGATORIOS (sin default) caben en los de la chica: una llamada con los
  // parámetros de la chica encaja con las dos (como registrar_combustible_app 24/26). Sobrecargas donde la grande exige más
  // parámetros que los que tiene la chica NO son ambiguas (cada llamada encaja con una sola).
  const rows = await dbQuery(env, `
    select a.proname, 2 as n, array[a.oid::regprocedure::text, b.oid::regprocedure::text] firmas
      from pg_proc a
      join pg_namespace s on s.oid = a.pronamespace and s.nspname = 'sgc'
      join pg_proc b on b.pronamespace = a.pronamespace and b.proname = a.proname and b.oid <> a.oid
                    and (b.pronargs > a.pronargs or (b.pronargs = a.pronargs and b.oid > a.oid))
                    and b.pronargs - b.pronargdefaults <= a.pronargs
     where a.prokind = 'f'`);
  const malas = (Array.isArray(rows) ? rows : []).filter((r) => llamadas.has(r.proname) && !(r.proname in excepciones));
  console.log(`audit-sin-sobrecargas (${env.entorno}): ${llamadas.size} RPC llamadas desde ${dirs.length} base(s) de código; ${rows.length} par(es) ambiguo(s) en sgc.`);
  if (malas.length) {
    console.error('\n🔴 Funciones llamadas por el front con MÁS de una versión (PostgREST no podrá elegir):');
    for (const r of malas) console.error(`  - sgc.${r.proname} (${r.n}): ${(r.firmas ?? []).join(' | ')}`);
    console.error('\nBorra la firma vieja (migración que haga `drop function` de la sobrante) o, si es a propósito, agrégala a scripts/sin-sobrecargas.excepciones.json con el motivo.');
    process.exit(1);
  }
  console.log('✓ ninguna función llamada por el front tiene sobrecargas sin justificar.');
}
