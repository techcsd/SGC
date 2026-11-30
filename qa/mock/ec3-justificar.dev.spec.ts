// EC3 — Conciliación: justificar un hallazgo abierto. Requiere un hallazgo sembrado en dev con clave `fuera_de_canal||999998` (ver qa/release-1.238.0.md).
//   QA_BASE_URL=http://localhost:4300 QA_DEV_PASSWORD=… npx playwright test -c playwright.mock.config.ts ec3-justificar
import { expect, test } from '@playwright/test';

const EMAIL = process.env['QA_DEV_EMAIL'] ?? 'tecnologia@constructorasd.com';
const PASSWORD = process.env['QA_DEV_PASSWORD'] ?? '';
const BASE = process.env['QA_BASE_URL'] ?? 'http://localhost:4300';

test.describe('EC3 justificar hallazgo', () => {
  test.skip(!PASSWORD, 'sin QA_DEV_PASSWORD');
  test.setTimeout(120_000);

  test('el motivo corto no deja justificar; con motivo válido el hallazgo queda resuelto y sigue así al recargar', async ({ page }) => {
    await page.addInitScript(() => { try { localStorage.setItem('sgc_logo_al_refrescar', '0'); } catch { /* sin storage */ } });
    await page.goto(`${BASE}/auth`);
    await page.locator('#email').fill(EMAIL);
    await page.locator('#password').fill(PASSWORD);
    await page.locator('button[type="submit"]').click();
    await page.waitForURL('**/dashboard', { timeout: 40_000 });
    await page.keyboard.press('Escape');
    await page.goto(`${BASE}/tecnologia/odoo-conciliacion`);
    const fila = page.locator('tr', { hasText: 'Hallazgo de prueba EC3' });
    await expect(fila).toBeVisible({ timeout: 20_000 });
    await expect(fila).toContainText('Abierto');
    await fila.getByRole('button', { name: 'Justificar' }).click();
    const boton = page.getByRole('button', { name: 'Justificar hallazgo' });
    await page.locator('.oc-just__texto').fill('corto');
    await expect(boton).toBeDisabled();
    await page.locator('.oc-just__texto').fill('Prueba EC3: hallazgo explicado y aceptado por Tecnología.');
    await expect(boton).toBeEnabled();
    const resp = page.waitForResponse((r) => r.url().includes('odoo_discrepancia_justificar'));
    await boton.click();
    expect((await resp).status()).toBeLessThan(300);
    await expect(page.locator('tr', { hasText: 'Hallazgo de prueba EC3' })).toContainText('Resuelto');
    await page.reload();
    await expect(page.locator('tr', { hasText: 'Hallazgo de prueba EC3' })).toContainText('Resuelto', { timeout: 20_000 });
    await page.screenshot({ path: 'qa/mock/capturas/ec3-justificado.png' });
  });
});
