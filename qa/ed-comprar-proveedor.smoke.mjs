// qa/ed-comprar-proveedor.smoke.mjs — aprobar una requisición (dev, es_prueba) con «Todo a compra» + proveedor opcional.
// Uso: SGC_REQ_ID=<uuid> [SGC_PROV_ID=<uuid>] node qa/ed-comprar-proveedor.smoke.mjs  (ng serve en :4200 con env dev)
// Encontró: ver salida (sección de proveedor visible, OC borrador creada o solicitud pendiente).
// Queda como registro de QA de ED18b.
import '../scripts/lib/load-env.mjs';
import { chromium } from '@playwright/test';
const BASE = 'http://localhost:4200', URL_ = process.env.SUPABASE_URL_DEV, KEY = process.env.SUPABASE_SERVICE_ROLE_KEY_DEV;
const REQ = process.env.SGC_REQ_ID, PROV = process.env.SGC_PROV_ID || '';
const link = await (await fetch(`${URL_}/auth/v1/admin/generate_link`, { method: 'POST', headers: { apikey: KEY, Authorization: `Bearer ${KEY}`, 'Content-Type': 'application/json' }, body: JSON.stringify({ type: 'magiclink', email: 'qa_admin@constructorasd.com' }) })).json();
const browser = await chromium.launch({ headless: true });
const page = await (await browser.newContext({ viewport: { width: 1440, height: 1000 } })).newPage();
let hash = null;
page.on('response', (r) => { const l = r.headers()['location']; if (r.status() >= 300 && l?.includes('access_token=')) hash = l.split('#')[1]; });
await page.goto(link.action_link ?? link.properties.action_link, { waitUntil: 'commit' }).catch(() => {});
await page.waitForTimeout(1500);
await page.goto(`${BASE}/#${hash}`, { waitUntil: 'networkidle', timeout: 60000 });
await page.goto(`${BASE}/inventario/requisiciones?req=${REQ}`, { waitUntil: 'networkidle', timeout: 60000 });
await page.waitForTimeout(2000);
if (await page.locator('.novedades__velo').first().isVisible().catch(() => false)) { await page.keyboard.press('Escape'); await page.waitForTimeout(500); }
await page.getByRole('button', { name: /^Aprobar$/ }).click();
await page.waitForTimeout(1500);
await page.getByRole('button', { name: /Todo a compra/ }).click();
await page.waitForTimeout(800);
const seccion = await page.getByText('Proveedor de la compra (opcional)').isVisible();
console.log('seccion proveedor visible:', seccion);
if (PROV) await page.locator('#req-prov').selectOption(PROV);
await page.screenshot({ path: 'qa/ed-comprar-proveedor.png' });
await page.getByRole('button', { name: /Confirmar aprobación/ }).click();
await page.waitForTimeout(4000);
console.log('toast/texto:', (await page.locator('body').innerText()).match(/orden de compra en borrador creada|solicitud de compra creada|No se pudo[^\n]*/)?.[0]);
await browser.close();
