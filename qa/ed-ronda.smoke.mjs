// qa/ed-ronda.smoke.mjs — pasada headless de las pantallas de la ronda ED (01-dic-2026) contra sgc-dev.
// Encontró: ver salida de la corrida (carga, errores de consola, textos clave por ruta).
// Queda como registro de QA de la ronda; requiere `npm run env:dev` + `ng serve --port 4200`.
import '../scripts/lib/load-env.mjs';
import { chromium } from '@playwright/test';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = dirname(fileURLToPath(import.meta.url));
const BASE = 'http://localhost:4200';
const OUT = join(__dirname, 'ed-ronda');
const EMAIL = process.env.SGC_QA_EMAIL || 'qa_admin@constructorasd.com';
const URL_ = process.env.SUPABASE_URL_DEV, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY_DEV;

const RUTAS = [
  ['ED2 articulos', '/inventario/articulos', /Art[ií]culos/i],
  ['ED3 categorias', '/inventario/categorias', /Categor[ií]as/i],
  ['ED5 nomina', '/rrhh/nomina', /N[oó]mina/i],
  ['ED6 combustible', '/flota/combustible', /Combustible/i],
  ['ED7 transferencias', '/flota/transferencias', /Transferencias/i],
  ['ED1 vetados', '/proyectos/personal/vetados', /Vetad/i],
  ['ED9 oficina flota', '/flota/oficina', /Oficina|Raykler|agente/i],
  ['ED9 oficina inventario', '/inventario/oficina', /Oficina|Raykler|agente/i],
  ['ED12 agentes', '/tecnologia/agentes', /Agentes/i],
  ['ED10 soporte', '/soporte', /reporte|soporte/i],
];

(async () => {
  const link = await (await fetch(`${URL_}/auth/v1/admin/generate_link`, { method: 'POST',
    headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ type: 'magiclink', email: EMAIL }) })).json();
  const al = link?.action_link ?? link?.properties?.action_link;
  if (!al) throw new Error('sin magic link: ' + JSON.stringify(link).slice(0, 200));
  const browser = await chromium.launch({ headless: true });
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage();
  let errs = [];
  page.on('pageerror', (e) => errs.push('PAGEERROR ' + e.message.slice(0, 160)));
  page.on('console', (m) => { if (m.type() === 'error') errs.push('CONSOLE ' + m.text().slice(0, 160)); });
  let hash = null;
  page.on('response', (r) => { if (r.status() >= 300 && r.status() < 400) { const l = r.headers()['location']; if (l?.includes('access_token=')) hash = l.split('#')[1]; } });
  await page.goto(al, { waitUntil: 'commit', timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(1500);
  if (!hash) throw new Error('sin tokens');
  await page.goto(`${BASE}/#${hash}`, { waitUntil: 'networkidle', timeout: 60000 });
  let fallos = 0;
  for (const [n, ruta, re] of RUTAS) {
    errs = [];
    await page.goto(BASE + ruta, { waitUntil: 'networkidle', timeout: 60000 }).catch(() => {});
    await page.waitForTimeout(1500);
    const velo = page.locator('.novedades__velo').first();
    if (await velo.isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await page.waitForTimeout(400); }
    const txt = await page.locator('body').innerText().catch(() => '');
    const enRuta = page.url().includes(ruta);
    const ok = enRuta && re.test(txt) && !/\[transporte\]|Error al cargar/i.test(txt) && !errs.some((e) => /PAGEERROR|NG0|TypeError/.test(e));
    if (!ok) fallos++;
    console.log(ok ? 'OK  ' : 'FAIL', n, enRuta ? '' : '(redirigió a ' + page.url() + ')', errs.slice(0, 2).join(' | '));
    await page.screenshot({ path: `${OUT}-${n.split(' ')[0]}-${ruta.replace(/\W+/g, '_')}.png` }).catch(() => {});
  }
  await browser.close();
  console.log('fallos:', fallos);
  process.exit(fallos ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(2); });
