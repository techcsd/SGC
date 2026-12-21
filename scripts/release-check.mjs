// scripts/release-check.mjs — CP5 (docs/STAGING.md) — gate de "dev es staging real".
// Corre ANTES de todo PR `dev → main`. No reemplaza el flujo de BU1 (regla 18) —
// lo CIERRA: hasta ahora nada impedía mandar `dev → main` sin que la migración se
// hubiera probado de verdad, sin un registro humano de quién probó qué versión, ni
// sin que los evals de Compa hubieran corrido verdes tras tocar la edge `assistant`.
//
//   node scripts/release-check.mjs --env dev --version 1.191.0
//   node scripts/release-check.mjs --env dev --version 1.191.0 --yes          (no interactivo)
//   node scripts/release-check.mjs --env dev --version 1.191.0 --skip-build   (SOLO debugging local de este script — NUNCA para un release real)
//   node scripts/release-check.mjs --env dev --version 1.191.0 --dias 21      (ventana del heurístico de "archivos tocados recientemente"; default 14)
//   node scripts/release-check.mjs --env dev --version 1.191.0 --hotfix "sin tiempo para QA, arregla incidente en prod"  (DN-14: salta check3, motivo obligatorio y queda impreso)
//
// --env: el entorno CUYO ESTADO se audita (ledger de migraciones, etc.) — en el
// flujo normal (feature/* → dev → main) siempre es `dev`, porque lo que se está
// verificando es "¿dev ya vivió y probó esto antes de ir a prod?". Reusa
// resolverEnv (igual que el resto de scripts/*): sin --env no corre.
//
// 5 checks, cada uno imprime PASS/FAIL/SKIP (nunca un salto silencioso):
//   1. Dev tuvo tiempo de "respirar" (>=24h desde el último commit de la rama dev)
//      O hay un OK explícito de Xaviel en qa/release-<version>.md (línea que empieza
//      con "OK:" o "**OK de Xaviel**").
//   2. Las migraciones sql/ tocadas recientemente (heurístico: desde el último tag
//      de git, o si no hay tags, en los últimos --dias días) están en el ledger
//      sgc.migraciones_aplicadas del entorno auditado, CON el mismo checksum.
//   3. qa/release-<version>.md existe, no es un stub, Y (DN-14) tiene al menos
//      una casilla "- [x]" marcada de verdad + una línea "Probado por: <nombre>
//      · <fecha>" (antes aprobaba con el solo texto, sin que nadie probara).
//      `--hotfix "<motivo>"` lo salta (motivo obligatorio, queda impreso).
//   4. Si supabase/functions/assistant/index.ts cambió en la misma ventana: los
//      evals de Compa (qa/compa-evals-<entorno>.json, generado por
//      scripts/compa-evals.mjs) están frescos (<24h) y 100% verdes. Si NO cambió,
//      se imprime SKIP explícito (nunca se omite en silencio).
//   5. `npm run build` (y `npm run test:unit`/`npm test` si existe) salen en verde.
//      Es el check más lento → va último. `--skip-build` lo salta (debugging local
//      de release-check.mjs únicamente).
//
// Exit code: 1 si algún check es FAIL. 0 si todo es PASS/SKIP.
import './lib/load-env.mjs';
import { resolverEnv, dbQuery } from './lib/entorno.mjs';
import { okLineaValida } from './lib/ok-linea.mjs';
import { registroPruebaValido } from './lib/registro-prueba.mjs';
import { execSync } from 'node:child_process';
import { existsSync, readFileSync, statSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const argv = process.argv.slice(2);

function flag(name) {
  const i = argv.indexOf(name);
  if (i === -1) return undefined;
  const next = argv[i + 1];
  return next && !next.startsWith('--') ? next : true;
}

const VERSION = flag('--version');
if (!VERSION || typeof VERSION !== 'string') {
  console.error('🔴 falta --version X.Y.Z');
  console.error('Uso: node scripts/release-check.mjs --env dev --version X.Y.Z [--yes] [--skip-build] [--dias N]');
  process.exit(1);
}
const SKIP_BUILD = argv.includes('--skip-build');
const DIAS = Number(flag('--dias')) || 14;
// DN-14: `--hotfix <motivo>` se salta la exigencia de casilla marcada +
// "Probado por" de check3 (QA humana real puede no ser viable en un hotfix
// urgente) — pero exige un motivo no vacío, y queda impreso en el reporte
// (nunca un bypass silencioso).
const HOTFIX_MOTIVO = flag('--hotfix');
if (argv.includes('--hotfix') && (HOTFIX_MOTIVO === true || !HOTFIX_MOTIVO.trim())) {
  console.error('🔴 --hotfix exige un motivo: --hotfix "texto del motivo"');
  process.exit(1);
}

const env = await resolverEnv(argv); // exige --env dev|prod; confirma banner si prod

const resultados = []; // { id, titulo, estado: 'PASS'|'FAIL'|'SKIP', detalle: string[] }
function reportar(id, titulo, estado, detalle = []) {
  resultados.push({ id, titulo, estado, detalle: Array.isArray(detalle) ? detalle : [detalle] });
  const icono = estado === 'PASS' ? '✅' : estado === 'SKIP' ? '⏭ ' : '🔴';
  console.log(`\n${icono} [${id}] ${titulo} — ${estado}`);
  for (const l of resultados[resultados.length - 1].detalle) console.log(`     ${l}`);
}

function git(cmd) {
  try { return execSync(`git ${cmd}`, { cwd: ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim(); }
  catch { return null; }
}

function ultimoTag() {
  return git('describe --tags --abbrev=0');
}

// Heurístico compartido (checks 2 y 4): archivos tocados en pathSpec desde el
// último tag de git, o si no hay tags (hoy no hay ninguno en este repo), en los
// últimos --dias días. El día que el repo adopte tags de versión, este heurístico
// se vuelve automáticamente más preciso sin tocar el script.
function archivosCambiadosDesde(pathSpec) {
  const tag = ultimoTag();
  let out;
  if (tag) out = git(`diff --name-only --diff-filter=AM ${tag}..HEAD -- ${pathSpec}`);
  else out = git(`log --since="${DIAS} days ago" --name-only --diff-filter=AM --pretty=format: -- ${pathSpec}`);
  if (!out) return { archivos: [], referencia: tag ? `tag ${tag}` : `últimos ${DIAS} días (sin tags en el repo)` };
  const archivos = [...new Set(out.split('\n').map((s) => s.trim()).filter(Boolean))];
  return { archivos, referencia: tag ? `tag ${tag}` : `últimos ${DIAS} días (sin tags en el repo)` };
}

// ── Check 1 — dev respiró, o hay OK explícito ────────────────────────────────
// CR3 (hallazgo del HANDOFF de CQ): antes bastaba con que el archivo contuviera
// el TEXTO "OK de Xaviel" en cualquier parte, así que "**OK de Xaviel** (pendiente)"
// pasaba igual que un OK real. okLineaValida() (scripts/lib/ok-linea.mjs, con
// su propia prueba en release-check.test.mjs) exige fecha y sin negaciones.
function check1() {
  const ts = git('log -1 --format=%ct dev') ?? git('log -1 --format=%ct origin/dev');
  const releasePath = join(ROOT, 'qa', `release-${VERSION}.md`);
  let okMarcado = false;
  if (existsSync(releasePath)) {
    try { okMarcado = okLineaValida(readFileSync(releasePath, 'utf8')); } catch { /* noop */ }
  }

  if (!ts) {
    if (okMarcado) return reportar('breathe', 'Dev tuvo tiempo de respirar / OK explícito', 'PASS', [`no se pudo leer la fecha del último commit de 'dev' (¿rama local ausente?), pero hay un OK explícito en ${releasePath}.`]);
    return reportar('breathe', 'Dev tuvo tiempo de respirar / OK explícito', 'FAIL', [
      `no se pudo determinar la fecha del último commit de 'dev' (ni local ni origin/dev) y no hay OK explícito en qa/release-${VERSION}.md.`,
      'Convención del OK: una línea que empiece con "OK:" o "**OK de Xaviel**", CON FECHA, y sin "pendiente/falta/no/skip" en esa misma línea.',
    ]);
  }
  const horas = (Date.now() / 1000 - Number(ts)) / 3600;
  if (horas >= 24) return reportar('breathe', 'Dev tuvo tiempo de respirar / OK explícito', 'PASS', [`último commit de 'dev' hace ${horas.toFixed(1)}h (≥24h).`]);
  if (okMarcado) return reportar('breathe', 'Dev tuvo tiempo de respirar / OK explícito', 'PASS', [`último commit de 'dev' hace solo ${horas.toFixed(1)}h, pero hay OK explícito en qa/release-${VERSION}.md.`]);
  return reportar('breathe', 'Dev tuvo tiempo de respirar / OK explícito', 'FAIL', [
    `último commit de 'dev' hace solo ${horas.toFixed(1)}h (<24h) y no hay OK explícito.`,
    `Esperar, o agregar una línea "OK: <quién, qué probó, fecha>" en qa/release-${VERSION}.md.`,
  ]);
}

// ── Check 2 — migraciones de esta ventana en el ledger del entorno auditado ──
async function check2() {
  const { archivos: todos, referencia } = archivosCambiadosDesde('sql');
  // Los scripts de reversa (sql/_reversa/) son rollback manual y los de sql/tests/ son pruebas que se corren a mano:
  // ninguno se aplica, no van al ledger.
  const archivos = todos.filter((f) => !/(^|[\/])(_reversa|tests)[\/]/.test(f));
  if (!archivos.length) {
    return reportar('ledger', `Migraciones sql/ en el ledger (${env.entorno})`, 'PASS', [`sin archivos sql/* tocados desde ${referencia}.`]);
  }
  const faltantes = [];
  const ok = [];
  for (const archivo of archivos) {
    const archivoNorm = archivo.replace(/\\/g, '/');
    // `git log --name-only` lista TODA ruta tocada en CUALQUIER commit de la
    // ventana, incluida la ruta vieja de un archivo luego renombrado (un
    // rename con cambios grandes no se detecta como "R" y queda como
    // delete+add de rutas distintas). Esa ruta vieja ya no existe en el
    // working tree y no hay nada que verificar -- se salta ANTES de
    // consultar el ledger, no después, para no reportarla como un hueco
    // real (bug real, encontrado en vivo: sql/2026-10-30-cy24k-oc-lee-odoo-
    // directo.sql se renombró desde -oc-sin-incierto-por-aprobar.sql y el
    // check seguía reclamando la ruta vieja aunque la nueva sí estaba en el
    // ledger).
    const full = join(ROOT, archivoNorm);
    if (!existsSync(full)) continue;
    let fila;
    try {
      const rows = await dbQuery(env, `select checksum from sgc.migraciones_aplicadas where archivo='${archivoNorm.replace(/'/g, "''")}' limit 1`);
      fila = Array.isArray(rows) ? rows[0] : null;
    } catch (e) {
      faltantes.push(`${archivoNorm} — no se pudo consultar el ledger: ${String(e.message).slice(0, 160)}`);
      continue;
    }
    if (!fila) { faltantes.push(`${archivoNorm} — no está en sgc.migraciones_aplicadas de ${env.entorno}`); continue; }
    const checksum = createHash('sha256').update(readFileSync(full, 'utf8').replace(/\r\n/g, '\n')).digest('hex');
    if (fila.checksum !== checksum) { faltantes.push(`${archivoNorm} — en el ledger pero con OTRO contenido (checksum no coincide); reaplica con apply-migration.mjs --env ${env.entorno}`); continue; }
    ok.push(archivoNorm);
  }
  if (faltantes.length) {
    return reportar('ledger', `Migraciones sql/ en el ledger (${env.entorno})`, 'FAIL', [
      `${faltantes.length}/${archivos.length} archivo(s) sql/ (desde ${referencia}) NO están verificados en el ledger de ${env.entorno}:`,
      ...faltantes.map((f) => `- ${f}`),
    ]);
  }
  return reportar('ledger', `Migraciones sql/ en el ledger (${env.entorno})`, 'PASS', [`${ok.length} archivo(s) sql/ (desde ${referencia}) verificados en el ledger de ${env.entorno}.`]);
}

// ── Check 3 — registro humano de prueba (qa/release-<version>.md) ───────────
function check3() {
  const path = join(ROOT, 'qa', `release-${VERSION}.md`);
  if (!existsSync(path)) {
    return reportar('registro', 'Registro de prueba qa/release-<version>.md', 'FAIL', [
      `falta ${path}. Crea el archivo con algo como:`,
      '',
      '  # Release 1.191.0',
      '  - Equipo/tester: <nombre>',
      '  - Qué se probó: <flujo(s) ejercitados en dev.sgcconstructorasd.com>',
      '  - Versión de origen (si se prueba una actualización): <X.Y.Z anterior>',
      '  - Resultado: OK | FALLA (detalle)',
      '  - Fecha: <YYYY-MM-DD>',
      '',
      'Si Xaviel ya dio el visto bueno sin esperar 24h, agrega además una línea "OK: <detalle> <fecha>" sin negaciones (ver check 1).',
    ]);
  }
  const contenido = readFileSync(path, 'utf8');
  const lineas = contenido.split('\n').map((l) => l.trim()).filter(Boolean);
  if (contenido.trim().length < 80 || lineas.length < 3) {
    return reportar('registro', 'Registro de prueba qa/release-<version>.md', 'FAIL', [`${path} existe pero parece un stub (${contenido.trim().length} caracteres, ${lineas.length} línea(s) no vacías) — completa el registro real de prueba.`]);
  }
  // DN-14: un stub con texto ya no basta — exige al menos una casilla "- [x]"
  // marcada de verdad y una línea "Probado por: <nombre> · <fecha>". El
  // hallazgo real (ronda DM) fue un release-check que aprobaba con TODAS las
  // casillas en "- [ ]" porque solo miraba longitud/cantidad de líneas.
  if (HOTFIX_MOTIVO) {
    return reportar('registro', 'Registro de prueba qa/release-<version>.md', 'PASS', [`${path} presente.`, `--hotfix: "${HOTFIX_MOTIVO}" — se salta la exigencia de casilla marcada + "Probado por" (queda registrado aquí, no es un bypass silencioso).`]);
  }
  const { ok, motivos } = registroPruebaValido(contenido);
  if (!ok) {
    return reportar('registro', 'Registro de prueba qa/release-<version>.md', 'FAIL', [
      `${path} existe pero no tiene prueba humana real registrada:`,
      ...motivos.map((m) => `- ${m}`),
      'Marca al menos una casilla real tras probar, y agrega "Probado por: <nombre> · <fecha>".',
      'Si es un hotfix sin tiempo para QA humana: --hotfix "<motivo>" (queda registrado, no es silencioso).',
    ]);
  }
  return reportar('registro', 'Registro de prueba qa/release-<version>.md', 'PASS', [`${path} (${lineas.length} líneas) con casilla marcada y "Probado por" presentes.`]);
}

// ── Check 4 — evals de Compa, solo si la edge assistant cambió en la ventana ──
function check4() {
  const { archivos, referencia } = archivosCambiadosDesde('supabase/functions/assistant/index.ts');
  if (!archivos.length) {
    return reportar('compa-evals', 'Evals de Compa (si tocó assistant/index.ts)', 'SKIP', [`supabase/functions/assistant/index.ts sin cambios desde ${referencia}.`]);
  }
  const reportePath = join(ROOT, 'qa', `compa-evals-${env.entorno}.json`);
  if (!existsSync(reportePath)) {
    return reportar('compa-evals', 'Evals de Compa (si tocó assistant/index.ts)', 'FAIL', [
      `assistant/index.ts cambió (desde ${referencia}) pero falta ${reportePath}.`,
      `Corre: node scripts/compa-evals.mjs --env ${env.entorno}`,
    ]);
  }
  const edadHoras = (Date.now() - statSync(reportePath).mtimeMs) / 3600000;
  if (edadHoras > 24) {
    return reportar('compa-evals', 'Evals de Compa (si tocó assistant/index.ts)', 'FAIL', [
      `${reportePath} tiene ${edadHoras.toFixed(1)}h (>24h) — puede no reflejar el código actual.`,
      `Corre de nuevo: node scripts/compa-evals.mjs --env ${env.entorno}`,
    ]);
  }
  let data;
  try { data = JSON.parse(readFileSync(reportePath, 'utf8')); } catch (e) {
    return reportar('compa-evals', 'Evals de Compa (si tocó assistant/index.ts)', 'FAIL', [`${reportePath} no es JSON válido: ${String(e.message).slice(0, 160)}`]);
  }
  const resultadosEval = Array.isArray(data.resultados) ? data.resultados : [];
  if (!resultadosEval.length) {
    return reportar('compa-evals', 'Evals de Compa (si tocó assistant/index.ts)', 'FAIL', [`${reportePath} no tiene casos (resultados vacío).`]);
  }
  const fallidos = resultadosEval.filter((r) => !r.ok);
  if (fallidos.length) {
    return reportar('compa-evals', 'Evals de Compa (si tocó assistant/index.ts)', 'FAIL', [
      `${fallidos.length}/${resultadosEval.length} caso(s) de Compa fallando en ${reportePath}:`,
      ...fallidos.map((f) => `- ${f.id}: ${f.motivo ?? (f.fallos ?? []).join(' · ')}`),
    ]);
  }
  return reportar('compa-evals', 'Evals de Compa (si tocó assistant/index.ts)', 'PASS', [`${resultadosEval.length} caso(s) OK (reporte de hace ${edadHoras.toFixed(1)}h, assistant/index.ts cambió desde ${referencia}).`]);
}

// ── Check 5 — CU2: tablas de `public` expuestas sin RLS/política ────────────
// Deliberadamente NO usa audit-rls-tablas-nuevas.mjs (ese audita `sgc` y hoy
// tiene deuda preexistente sin relación con CU2 — no debe bloquear este gate).
function check5Seguridad() {
  const out = correr(`node scripts/audit-public-schema-cu2.mjs --env ${env.entorno} --yes`);
  if (!out.ok) {
    return reportar('seguridad-public', 'Tablas de `public` expuestas sin RLS/política — CU2', 'FAIL', [
      'scripts/audit-public-schema-cu2.mjs encontró una tabla de `public` expuesta (RLS desactivada o GRANT directo sin política):',
      ...out.out.split('\n').filter(Boolean).slice(-25),
    ]);
  }
  return reportar('seguridad-public', 'Tablas de `public` expuestas sin RLS/política — CU2', 'PASS', ['sin tablas expuestas en `public` (sgc.* queda para audit-rls-tablas-nuevas.mjs, on-demand).']);
}

// ── Check 5b — EL-H2: ninguna función llamada por el front con más de una versión en la base ────────────
function check5bSobrecargas() {
  const out = correr(`node scripts/audit-sin-sobrecargas.mjs --env ${env.entorno} --yes`);
  if (!out.ok) {
    return reportar('sobrecargas', 'Funciones sin sobrecargas (EL-H2)', 'FAIL', [
      'scripts/audit-sin-sobrecargas.mjs: una función de sgc llamada por el front tiene más de una versión (PostgREST no podrá elegir):',
      ...out.out.split('\n').filter(Boolean).slice(-15),
    ]);
  }
  return reportar('sobrecargas', 'Funciones sin sobrecargas (EL-H2)', 'PASS', ['ninguna función llamada por el front tiene sobrecargas sin justificar.']);
}

// ── Check 6 — build + tests (último por ser el más lento) ───────────────────
function correr(cmd) {
  try {
    const out = execSync(cmd, { cwd: ROOT, encoding: 'utf8', stdio: 'pipe', maxBuffer: 1024 * 1024 * 50, timeout: 10 * 60 * 1000 });
    return { ok: true, out };
  } catch (e) {
    return { ok: false, out: `${e.stdout ?? ''}\n${e.stderr ?? ''}`.slice(-4000) };
  }
}
function check6() {
  if (SKIP_BUILD) {
    return reportar('build', 'Build + tests', 'SKIP', ['--skip-build: SOLO para debugging local de release-check.mjs — nunca uses este flag para un release real.']);
  }
  const pkg = JSON.parse(readFileSync(join(ROOT, 'package.json'), 'utf8'));

  console.log('\n   ⏳ npm run build (incluye prebuild: guards + evals de Compa de código + gen-version)…');
  const build = correr('npm run build');
  if (!build.ok) {
    return reportar('build', 'Build + tests', 'FAIL', ['`npm run build` falló:', ...build.out.split('\n').slice(-30)]);
  }

  const testCmd = pkg.scripts?.['test:unit'] ? 'npm run test:unit' : pkg.scripts?.test ? 'npm test' : null;
  if (!testCmd) {
    return reportar('build', 'Build + tests', 'PASS', ['`npm run build` OK.', 'sin script de tests en package.json — omitido.']);
  }
  console.log(`   ⏳ ${testCmd}…`);
  const test = correr(testCmd);
  if (!test.ok) {
    return reportar('build', 'Build + tests', 'FAIL', ['`npm run build` OK.', `\`${testCmd}\` falló:`, ...test.out.split('\n').slice(-30)]);
  }
  return reportar('build', 'Build + tests', 'PASS', ['`npm run build` OK.', `\`${testCmd}\` OK.`]);
}

// CY21 punto 5 — runner comun de tests Deno (supabase/functions/**/*.test.ts).
// Si Deno no esta instalado en esta maquina, se omite (SKIP, no FAIL) — no es
// razonable bloquear el release por una herramienta local ausente; en CI debe
// estar instalada.
function check7() {
  if (SKIP_BUILD) return reportar('edge-tests', 'Tests Deno (edge functions)', 'SKIP', ['--skip-build.']);
  try {
    execSync('deno --version', { stdio: 'pipe' });
  } catch {
    return reportar('edge-tests', 'Tests Deno (edge functions)', 'SKIP', ['`deno` no está instalado en esta máquina — instálalo para que este check corra de verdad.']);
  }
  console.log('   ⏳ npm run test:edge (deno test sobre supabase/functions)…');
  const r = correr('npm run test:edge');
  if (!r.ok) {
    return reportar('edge-tests', 'Tests Deno (edge functions)', 'FAIL', ['`npm run test:edge` falló:', ...r.out.split('\n').slice(-40)]);
  }
  return reportar('edge-tests', 'Tests Deno (edge functions)', 'PASS', ['`npm run test:edge` OK.']);
}

// ── Main ──────────────────────────────────────────────────────────────────────
console.log(`▶ release-check — versión ${VERSION}, entorno auditado: ${env.entorno} (${env.ref})\n`);
console.log('docs/STAGING.md explica la disciplina detrás de este gate.');

check1();
await check2();
check3();
check4();
check5Seguridad();
check5bSobrecargas();
check6();
check7();

console.log('\n── Resumen ──');
for (const r of resultados) {
  const icono = r.estado === 'PASS' ? '✅' : r.estado === 'SKIP' ? '⏭ ' : '🔴';
  console.log(`  ${icono} ${r.estado.padEnd(4)} ${r.titulo}`);
}
const fallos = resultados.filter((r) => r.estado === 'FAIL');
if (fallos.length) {
  console.log(`\n🔴 ${fallos.length}/${resultados.length} check(s) en FAIL — NO promuevas dev → main hasta resolverlos.`);
  process.exit(1);
}
console.log(`\n✅ Todos los checks en PASS/SKIP (${resultados.length} total) — release-check OK para ${VERSION}.`);
