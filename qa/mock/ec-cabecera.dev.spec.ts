// EC5 — animación de cabecera: 22 pantallas variadas (módulos, internas, lazy, sin módulo) en la app local apuntando a DEV.
//   QA_BASE_URL=http://localhost:4300 QA_DEV_PASSWORD=… npx playwright test -c playwright.mock.config.ts ec-cabecera
// Comprueba: la animación aparece junto al h1 con la variante del módulo, no hay scroll horizontal nuevo, el título no queda tapado,
// con movimiento reducido las animaciones se detienen y con la preferencia apagada no se pinta. Capturas en qa/mock/capturas/.
import { expect, test, type Page } from '@playwright/test';

const EMAIL = process.env['QA_DEV_EMAIL'] ?? 'tecnologia@constructorasd.com';
const PASSWORD = process.env['QA_DEV_PASSWORD'] ?? '';
const BASE = process.env['QA_BASE_URL'] ?? 'http://localhost:4300';

// [ruta, variante esperada]
const PANTALLAS: Array<[string, string]> = [
  ['/inventario/articulos', 'inventario'], ['/inventario/conduces', 'inventario'], ['/inventario/salidas', 'inventario'],
  ['/compras/ordenes', 'compras'], ['/compras/proveedores', 'compras'],
  ['/rrhh/empleados', 'rrhh'], ['/rrhh/ausencias', 'rrhh'],
  ['/proyectos', 'proyectos'], ['/flota/vehiculos', 'flota'], ['/flota/mantenimientos', 'flota'],
  ['/bitacora/historial', 'bitacora'], ['/documentos/historial', 'documentos'], ['/legal/expedientes', 'legal'],
  ['/tareas/mis-tareas', 'tareas'], ['/reuniones', 'reuniones'], ['/tecnologia/inventario', 'tecnologia'],
  ['/tecnologia/dev-notes', 'developer'], ['/admin/usuarios', 'sistema'], ['/mensajes', 'mensajes'],
  ['/configuracion', 'grua'], ['/perfil', 'grua'], ['/dudas', 'grua'],
];

async function entrar(page: Page) {
  await page.addInitScript(() => { try { localStorage.setItem('sgc_logo_al_refrescar', '0'); } catch { /* sin storage */ } });
  await page.goto(`${BASE}/auth`);
  await page.locator('#email').fill(EMAIL);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/dashboard', { timeout: 40_000 });
  for (let i = 0; i < 4; i++) {
    const velo = page.locator('.novedades__velo, .lr').first();
    if (!(await velo.isVisible().catch(() => false))) { await page.waitForTimeout(500); if (!(await velo.isVisible().catch(() => false))) break; }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(400);
  }
}

test.describe('Cabecera animada (EC5)', () => {
  test.skip(!PASSWORD, 'sin QA_DEV_PASSWORD');
  test.setTimeout(240_000);

  test('Dashboard: grúa de 72 px junto al saludo', async ({ page }) => {
    await entrar(page);
    const g = page.locator('.dashboard-header app-saludo-animado');
    await expect(g).toBeVisible();
    const caja = (await g.boundingBox())!;
    expect(Math.round(caja.width)).toBe(72);
    await expect(g).toHaveAttribute('aria-hidden', 'true');
    await page.screenshot({ path: 'qa/mock/capturas/dashboard-grua.png', clip: { x: 0, y: 0, width: 1100, height: 220 } });
  });

  test('22 pantallas: variante correcta junto al título, sin scroll horizontal ni título tapado', async ({ page }) => {
    await entrar(page);
    const problemas: string[] = [];
    for (const [ruta, esperada] of PANTALLAS) {
      await page.goto(`${BASE}${ruta}`, { waitUntil: 'domcontentloaded' });
      const h1 = page.locator('main#main-content h1').first();
      try { await h1.waitFor({ state: 'visible', timeout: 12_000 }); } catch { problemas.push(`${ruta}: sin h1 visible`); continue; }
      const anim = h1.locator('.cabecera-anim');
      if (!(await anim.count())) { await page.waitForTimeout(1500); }
      if (!(await anim.count())) { problemas.push(`${ruta}: sin animación junto al h1`); continue; }
      const tam = await anim.evaluate((el) => getComputedStyle(el).getPropertyValue('--sa-tam').trim());
      if (tam !== '40px') problemas.push(`${ruta}: tamaño ${tam}`);
      const variante = await anim.getAttribute('data-variante');
      if (variante !== esperada) problemas.push(`${ruta}: variante ${variante} (esperada ${esperada})`);
      if (!(await anim.evaluate((el) => el.querySelector('svg')?.innerHTML.length ?? 0))) problemas.push(`${ruta}: SVG vacío`);
      const sc = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (sc > 1) problemas.push(`${ruta}: scroll horizontal +${sc}px`);
      // el icono no debe quedar encima del texto del título
      const a = (await anim.boundingBox())!;
      const rangoTexto = await h1.evaluate((el) => {
        const r = document.createRange();
        const nodo = [...el.childNodes].find((n) => n.nodeType === 3 && (n.textContent ?? '').trim());
        if (!nodo) return null;
        r.selectNodeContents(nodo);
        const b = r.getBoundingClientRect();
        return { x: b.x };
      });
      if (rangoTexto && a.x + a.width > rangoTexto.x + 1) problemas.push(`${ruta}: la animación toca el texto del título`);
    }
    expect(problemas).toEqual([]);
  });

  test('movimiento reducido: todas las animaciones quedan detenidas', async ({ page }) => {
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await entrar(page);
    const nombres = await page.locator('.dashboard-header app-saludo-animado svg *').evaluateAll((els) =>
      els.map((e) => getComputedStyle(e).animationName).filter((n) => n && n !== 'none'));
    expect(nombres).toEqual([]);
  });

  test('con la preferencia apagada no se pinta; encendida vuelve', async ({ page }) => {
    await entrar(page);
    await page.goto(`${BASE}/configuracion`);
    await page.getByRole('button', { name: /Apariencia/i }).first().click().catch(() => undefined);
    const bloque = page.locator('label.cfg__label', { hasText: 'Animaciones de cabecera' });
    await bloque.scrollIntoViewIfNeeded();
    const botones = bloque.locator('xpath=following-sibling::div[contains(@class,"cfg__seg")][1]//button');
    await Promise.all([page.waitForResponse((r) => r.url().includes('set_mi_preferencia') && r.ok()), botones.nth(1).click()]);
    await page.goto(`${BASE}/dashboard`);
    await expect(page.locator('.dashboard-header app-saludo-animado')).toBeHidden();
    await page.goto(`${BASE}/configuracion`);
    await page.getByRole('button', { name: /Apariencia/i }).first().click().catch(() => undefined);
    const b2 = page.locator('label.cfg__label', { hasText: 'Animaciones de cabecera' }).locator('xpath=following-sibling::div[contains(@class,"cfg__seg")][1]//button');
    await Promise.all([page.waitForResponse((r) => r.url().includes('set_mi_preferencia') && r.ok()), b2.nth(0).click()]);
    await page.goto(`${BASE}/dashboard`);
    await expect(page.locator('.dashboard-header app-saludo-animado')).toBeVisible();
  });

  for (const [ruta, v] of [['/flota/vehiculos', 'flota'], ['/inventario/articulos', 'inventario'], ['/compras/ordenes', 'compras'], ['/bitacora/historial', 'bitacora'], ['/legal/expedientes', 'legal']] as const) {
    for (const tema of ['light', 'dark'] as const) {
      test(`captura ${v} (${tema})`, async ({ page }) => {
        await page.addInitScript((t) => { try { localStorage.setItem('theme', t === 'dark' ? 'oscuro' : 'claro'); } catch { /* */ } }, tema);
        await entrar(page);
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), tema);
        await page.goto(`${BASE}${ruta}`, { waitUntil: 'domcontentloaded' });
        await page.evaluate((t) => document.documentElement.setAttribute('data-theme', t), tema);
        const h1 = page.locator('main#main-content h1').first();
        await h1.waitFor({ state: 'visible', timeout: 15_000 });
        await page.waitForTimeout(800);
        const caja = (await h1.boundingBox())!;
        await page.screenshot({ path: `qa/mock/capturas/cabecera-${v}-${tema}.png`, clip: { x: Math.max(0, caja.x - 20), y: Math.max(0, caja.y - 20), width: 520, height: caja.height + 40 } });
      });
    }
  }
});
