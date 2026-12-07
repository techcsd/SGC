// EG4 — mide la carga de pantallas con Chromium (Playwright): tiempo a primer contenido, a networkidle y nº de peticiones.
// Reutilizable antes/después de un cambio de rendimiento. Contra DEV (usuario QA con contraseña de dev):
//
//   $env:QA_EMAIL="qa_admin@constructorasd.com"; $env:QA_PASSWORD="…"
//   node scripts/qa/medir-carga.mjs --base https://dev.sgcconstructorasd.com [--json salida.json]
//
// Mide cada ruta 2 veces (fría y con caché) y reporta la mediana. Solo lectura (solo navega).
import { chromium } from '@playwright/test';
import { writeFileSync } from 'node:fs';

const argv = process.argv.slice(2);
const val = (n, d) => { const i = argv.indexOf(n); return i > -1 ? argv[i + 1] : d; };
const BASE = val('--base', 'http://localhost:4200').replace(/\/$/, '');
const email = process.env.QA_EMAIL; const pass = process.env.QA_PASSWORD;
if (!email || !pass) { console.error('Faltan QA_EMAIL y QA_PASSWORD (usuario de DEV).'); process.exit(1); }

const RUTAS = [
  '/dashboard', '/inventario/requisiciones', '/inventario/salidas', '/inventario/articulos', '/inventario/stock-odoo',
  '/flota/vehiculos', '/flota/combustible', '/compras', '/proyectos', '/tecnologia/cotizaciones', '/tecnologia/proveedores',
  '/tecnologia/compras', '/tecnologia/compras/nueva', '/tecnologia/odoo-sync', '/inventario/oficina',
];

const mediana = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)]; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
const page = await ctx.newPage();
await page.goto(`${BASE}/auth`);
await page.waitForSelector('input[type=email]', { state: 'attached', timeout: 30000 });
// Se setean por JS (el formulario de login monta el campo de contraseña con animación y fill() no lo ve «editable»).
await page.evaluate(([e, p]) => {
  const set = (el, v) => { Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value').set.call(el, v); el.dispatchEvent(new Event('input', { bubbles: true })); };
  set(document.querySelector('input[type=email]'), e);
  set(document.querySelector('input[type=password]'), p);
  [...document.querySelectorAll('button')].find((b) => b.type === 'submit').click();
}, [email, pass]);
await page.waitForURL(/dashboard/, { timeout: 30000 });

const filas = [];
for (const ruta of RUTAS) {
  const tiempos = []; const idle = []; const peticiones = [];
  for (let i = 0; i < 2; i++) {
    let n = 0;
    const onReq = (r) => { if (/supabase\.co/.test(r.url())) n++; };
    page.on('request', onReq);
    const t0 = Date.now();
    await page.goto(BASE + ruta, { waitUntil: 'domcontentloaded' });
    try { await page.waitForSelector('main h1, main .page-title, main table, main .sgc-card', { timeout: 15000 }); } catch { /* sin contenido */ }
    tiempos.push(Date.now() - t0);
    try { await page.waitForLoadState('networkidle', { timeout: 20000 }); } catch { /* sigue ocupado */ }
    idle.push(Date.now() - t0);
    peticiones.push(n);
    page.off('request', onReq);
  }
  filas.push({ ruta, primer_contenido_ms: mediana(tiempos), networkidle_ms: mediana(idle), peticiones_supabase: mediana(peticiones) });
}
await browser.close();

console.log(`Base: ${BASE}`);
console.log('ruta'.padEnd(34), 'contenido'.padStart(10), 'idle'.padStart(8), 'peticiones'.padStart(11));
for (const f of filas) console.log(f.ruta.padEnd(34), String(f.primer_contenido_ms).padStart(10), String(f.networkidle_ms).padStart(8), String(f.peticiones_supabase).padStart(11));
const j = val('--json', null);
if (j) writeFileSync(j, JSON.stringify({ base: BASE, fecha: new Date().toISOString(), filas }, null, 2));
