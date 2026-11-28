import { chromium, test, expect } from '@playwright/test';
import { loadQaUsers, login } from './helpers';

/**
 * EB-F8 — e2e de la Oficina de Agentes 3D (solo admin). Corre contra DEV/local (QA_BASE_URL), nunca contra prod:
 * incluye "pausar un agente", que escribe sgc.parametros (se deja reanudado al final).
 *   QA_BASE_URL=http://localhost:4200 npx playwright test qa/e2e/oficina-3d.spec.ts
 * Cubre: carga, clic en un agente (lista y 3D), pausa por agente (los demás siguen) y el fallback sin WebGL.
 */
const admin = loadQaUsers().find((u) => u.rol === 'admin');

async function abrir(page: import('@playwright/test').Page): Promise<void> {
  await login(page, admin!);
  await page.getByRole('button', { name: 'Entendido' }).click({ timeout: 1500 }).catch(() => undefined); // modal de novedades
  await page.goto('/tecnologia/oficina-3d', { waitUntil: 'domcontentloaded' });
  await page.waitForSelector('.of3d');
  await page.getByRole('button', { name: 'Entendido' }).click({ timeout: 1500 }).catch(() => undefined);
}

test.describe('Oficina 3D (admin)', () => {
  test.skip(!admin, 'No hay usuario QA admin en qa/qa-users.local.json');

  test('carga con los agentes y un clic abre el panel del agente', async ({ page }) => {
    await abrir(page);
    // la lista (equivalente accesible) o el 3D según el equipo: ambas muestran a los agentes
    if (await page.locator('.of3d__lista').count()) {
      await expect(page.locator('.of3d__item')).toHaveCount(10); // 9 agentes + «Tu mesa»
      await page.locator('.of3d__item', { hasText: 'Ingeniero' }).first().click();
    } else {
      await page.waitForSelector('canvas.of3d__canvas');
      const box = (await page.locator('canvas.of3d__canvas').boundingBox())!;
      for (let fy = 0.35; fy <= 0.8; fy += 0.05) for (let fx = 0.1; fx <= 0.9; fx += 0.04) {
        if (await page.locator('.of3d__panel').count()) break;
        await page.mouse.click(box.x + box.width * fx, box.y + box.height * fy);
      }
    }
    await expect(page.locator('.of3d__panel')).toBeVisible();
    await expect(page.locator('.of3d__panel h2').first()).not.toBeEmpty();
  });

  test('el 3D se carga bajo demanda y se libera al salir de la ruta', async ({ page }) => {
    await abrir(page);
    if (await page.locator('.of3d__lista').count()) await page.getByRole('button', { name: 'Vista 3D' }).click();
    await expect(page.locator('canvas.of3d__canvas')).toHaveCount(1, { timeout: 30_000 });
    await page.goto('/dashboard', { waitUntil: 'domcontentloaded' });
    await expect(page.locator('canvas.of3d__canvas')).toHaveCount(0);
  });

  test('pausar un agente no pausa a los demás (y se puede reanudar)', async ({ page }) => {
    await abrir(page);
    if (await page.locator('canvas.of3d__canvas').count()) await page.getByRole('button', { name: 'Vista en lista' }).click();
    await page.locator('.of3d__item', { hasText: 'Auditor' }).first().click();
    await page.getByRole('button', { name: 'Pausar este agente' }).click();
    await expect(page.locator('.of3d__panel .of3d__etq--grande')).toContainText('Pausado');
    await page.locator('.of3d__item', { hasText: 'Cronista' }).first().click();
    await expect(page.locator('.of3d__panel .of3d__etq--grande')).not.toContainText('Pausado');
    // reanuda para dejar dev como estaba
    await page.locator('.of3d__item', { hasText: 'Auditor' }).first().click();
    await page.getByRole('button', { name: 'Reanudar este agente' }).click();
    await expect(page.locator('.of3d__panel .of3d__etq--grande')).not.toContainText('Pausado');
  });
});

test.describe('Oficina 3D sin WebGL', () => {
  test.skip(!admin, 'No hay usuario QA admin en qa/qa-users.local.json');

  test('cae a la lista, avisa y no deja abrir el 3D', async ({ baseURL }) => {
    // navegador propio con WebGL desactivado (test.use({launchOptions}) no se permite dentro de un describe)
    const browser = await chromium.launch({ args: ['--disable-gpu', '--disable-3d-apis', '--disable-webgl', '--disable-webgl2'] });
    try {
      const page = await (await browser.newContext({ baseURL })).newPage();
      await abrir(page);
      await expect(page.locator('.of3d__lista')).toBeVisible();
      await expect(page.locator('.of3d__aviso').first()).toContainText('no admite 3D');
      await expect(page.getByRole('button', { name: 'Vista 3D' })).toBeDisabled();
      await expect(page.locator('canvas.of3d__canvas')).toHaveCount(0);
    } finally {
      await browser.close();
    }
  });
});
