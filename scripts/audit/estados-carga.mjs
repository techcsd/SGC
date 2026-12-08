// EG4 — auditoría de estados de carga: lista las pantallas (componentes con plantilla externa en
// src/app/pages/** y src/shared/components/**) que cargan datos al iniciar (ngOnInit / constructor /
// effect) y cuya plantilla NO tiene ningún estado de carga visible (skeleton, spinner, «Cargando…»,
// loading()/cargando()). Heurística de texto: avisa, no bloquea.
//
//   node scripts/audit/estados-carga.mjs            → lista y resumen
//   node scripts/audit/estados-carga.mjs --json     → JSON (para otras herramientas)
//   node scripts/audit/estados-carga.mjs --strict   → exit 1 si hay pantallas sin estado de carga
import { readdirSync, readFileSync, existsSync, statSync } from 'node:fs';
import { join, dirname, resolve, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..', '..');
const RAIZ = [join(ROOT, 'src', 'app', 'pages')];
const args = process.argv.slice(2);

function* archivos(dir) {
  for (const e of readdirSync(dir)) {
    const p = join(dir, e);
    if (statSync(p).isDirectory()) yield* archivos(p);
    else if (p.endsWith('.ts') && !p.endsWith('.spec.ts') && !p.endsWith('.routes.ts')) yield p;
  }
}

// Señales de que el componente carga datos solo al iniciar.
const CARGA = [
  /ngOnInit\s*\(\)[^{]*\{[\s\S]{0,1500}?(await\s+this\.|void\s+this\.|\.subscribe\(|this\.cargar|this\.load)/,
  /constructor\s*\([^)]*\)\s*\{[\s\S]{0,800}?(this\.cargar|this\.load|\.subscribe\()/,
  /effect\s*\(\s*\(\)\s*=>\s*\{[\s\S]{0,400}?(await|\.then\(|this\.cargar|this\.load)/,
];
// Señales de un estado de carga visible en la plantilla (o plantilla inline).
const ESTADO = [
  /<app-skeleton/i, /\bskeleton\b/i, /class="[^"]*spinner/i, /Cargando/i, /Loading/i,
  /\b(loading|cargando|leyendo|cargandoLista|isLoading|loadingX)\s*\(\)/, /@defer/, /(Abriendo|Leyendo|Validando|Procesando|Verificando|Preparando|Enviando)[^<{]{0,40}…/, /<app-loading/i, /sk__/,
];

const sin = [];
let total = 0;
for (const raiz of RAIZ) {
  if (!existsSync(raiz)) continue;
  for (const ts of archivos(raiz)) {
    const src = readFileSync(ts, 'utf8');
    const m = src.match(/templateUrl:\s*['"]([^'"]+)['"]/);
    let plantilla = '';
    if (m) {
      const h = resolve(dirname(ts), m[1]);
      if (!existsSync(h)) continue;
      plantilla = readFileSync(h, 'utf8');
    } else {
      const t = src.match(/template:\s*`([\s\S]*?)`/);
      if (!t) continue;
      plantilla = t[1];
    }
    if (!/@Component\(/.test(src)) continue;
    if (!CARGA.some((r) => r.test(src))) continue;
    if (/estados-carga:\s*ignorar/.test(src)) continue; // p. ej. un effect que solo dibuja un QR (no carga datos)
    total++;
    // El skeleton también puede vivir en el .ts (señal loading) aunque la plantilla lo importe de un hijo.
    if (ESTADO.some((r) => r.test(plantilla))) continue;
    sin.push(relative(ROOT, ts).replace(/\\/g, '/'));
  }
}

if (args.includes('--json')) {
  console.log(JSON.stringify({ revisadas: total, sinEstadoDeCarga: sin }, null, 2));
} else {
  console.log(`Pantallas que cargan datos al iniciar: ${total} · sin estado de carga visible: ${sin.length}`);
  for (const f of sin) console.log('  - ' + f);
}
if (args.includes('--strict') && sin.length) process.exit(1);
