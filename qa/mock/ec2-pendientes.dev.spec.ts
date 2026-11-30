// EC2 — pruebas de lo que quedó pendiente en la ronda EC. Corre contra la app local apuntando a DEV con un usuario de dev:
//   QA_BASE_URL=http://localhost:4300 QA_DEV_PASSWORD=… npx playwright test -c playwright.mock.config.ts ec2-pendientes
import { expect, test, type Browser, type Page } from '@playwright/test';

const EMAIL = process.env['QA_DEV_EMAIL'] ?? 'tecnologia@constructorasd.com';
const PASSWORD = process.env['QA_DEV_PASSWORD'] ?? '';
const BASE = process.env['QA_BASE_URL'] ?? 'http://localhost:4300';
const CONDUCE_DESPACHADO = '222e8ade-affd-448e-8f07-6b24f7c255b4';
const CONDUCE_CON_FOTO = '29319914-4ef4-4a7e-a4ee-aac30b0c25a6'; // salida cuya foto existe de verdad en el Storage de dev
// PNG 1×1 válido
const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');

async function entrar(page: Page, tema: 'light' | 'dark' = 'light') {
  await page.addInitScript((t) => {
    try {
      localStorage.setItem('sgc_logo_al_refrescar', '0');
      if (t === 'dark') { localStorage.setItem('sgc-theme', 'dark'); localStorage.setItem('sgc-theme-pref', 'oscuro'); }
    } catch { /* sin storage */ }
  }, tema);
  await page.goto(`${BASE}/auth`);
  await page.locator('#email').fill(EMAIL);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/dashboard', { timeout: 40_000 });
  for (let i = 0; i < 4; i++) {
    const velo = page.locator('.novedades__velo, .lr, .language-onboarding, app-language-onboarding [role="dialog"]').first();
    if (!(await velo.isVisible().catch(() => false))) { await page.waitForTimeout(600); if (!(await velo.isVisible().catch(() => false))) break; }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
}

async function restaurarSecciones(page: Page) {
  const botones = page.locator('.secciones-ocultas__boton');
  for (let i = 0; i < 6 && (await botones.count()) > 0; i++) {
    const guardado = page.waitForResponse((r) => r.url().includes('set_mi_preferencia'), { timeout: 8_000 }).catch(() => null);
    await botones.first().click();
    await guardado;
  }
}

test.describe('EC2 pendientes', () => {
  test.skip(!PASSWORD, 'sin QA_DEV_PASSWORD');
  test.setTimeout(150_000);

  test('Tecnología › Fuente de datos: 3 dominios, confirma antes de pasar a Odoo, cancelar no cambia nada', async ({ page }) => {
    await entrar(page);
    await page.goto(`${BASE}/tecnologia/odoo-fuente`);
    await expect(page.locator('h1')).toContainText('Fuente de datos');
    await expect(page.locator('.of-fila')).toHaveCount(3);
    const fila = page.locator('.of-fila', { hasText: 'Proveedores' });
    await expect(fila).toContainText('Trabaja con SGC');
    await fila.getByRole('button', { name: 'Pasar a Odoo' }).click();
    await expect(fila).toContainText('¿Pasar este dominio a Odoo?');
    await fila.getByRole('button', { name: 'Cancelar' }).click();
    await expect(fila).toContainText('Trabaja con SGC');
    await page.screenshot({ path: 'qa/mock/capturas/ec2-fuente.png' });
  });

  test('Fuente de datos: cambiar a Odoo y volver a SGC persiste en el servidor', async ({ page }) => {
    await entrar(page);
    await page.goto(`${BASE}/tecnologia/odoo-fuente`);
    const fila = page.locator('.of-fila', { hasText: 'Solicitar compra' });
    await expect(fila).toBeVisible();
    await fila.getByRole('button', { name: 'Pasar a Odoo' }).click();
    const resp = page.waitForResponse((r) => r.url().includes('odoo_fuente_dominio_set'));
    await fila.getByRole('button', { name: 'Sí, pasar a Odoo' }).click();
    const r = await resp;
    if (r.status() >= 400) {
      // Sin instancia de Odoo habilitada el servidor rechaza (55000): sigue en SGC y el usuario lo ve.
      await expect(fila).toContainText('Trabaja con SGC');
      test.info().annotations.push({ type: 'nota', description: `dev rechazó el cambio (${r.status()}); verificado el rechazo` });
      return;
    }
    await expect(fila).toContainText('Trabaja con Odoo');
    await page.reload();
    await expect(page.locator('.of-fila', { hasText: 'Solicitar compra' })).toContainText('Trabaja con Odoo');
    await page.locator('.of-fila', { hasText: 'Solicitar compra' }).getByRole('button', { name: 'Volver a SGC' }).click();
    await expect(page.locator('.of-fila', { hasText: 'Solicitar compra' })).toContainText('Trabaja con SGC');
  });

  test('Conduce: línea «Dañado» permite adjuntar foto, mostrarla y quitarla (sin confirmar el cierre)', async ({ page }) => {
    await entrar(page);
    await page.goto(`${BASE}/inventario/salidas/${CONDUCE_DESPACHADO}/conduce`);
    await page.getByRole('button', { name: 'Registrar entrega (firmar)' }).click();
    await page.getByRole('button', { name: 'Hubo faltantes' }).click();
    const linea = page.locator('.conduce-cierre__linea').first();
    await linea.locator('.conduce-cierre__falla-btn').click(); // «OK» → «Falló»
    await expect(page.locator('.conduce-cierre__foto-falta')).toHaveCount(0); // sin motivo «Dañado» no hay foto
    await linea.getByRole('button', { name: 'Llegó de menos' }).click();
    await expect(page.locator('.conduce-cierre__foto-falta')).toHaveCount(0);
    await linea.getByRole('button', { name: 'Dañado' }).click();
    await expect(page.locator('.conduce-cierre__foto-falta')).toHaveCount(1);
    await linea.locator('input[type="file"]').setInputFiles({ name: 'dano.png', mimeType: 'image/png', buffer: PNG });
    await expect(linea.locator('.conduce-cierre__foto-falta-img')).toBeVisible();
    await page.screenshot({ path: 'qa/mock/capturas/ec2-foto-danado.png' });
    await linea.getByRole('button', { name: 'Quitar foto' }).click();
    await expect(linea.locator('.conduce-cierre__foto-falta-img')).toHaveCount(0);
    await linea.getByRole('button', { name: 'Llegó de menos' }).click(); // cambiar de motivo oculta el control
    await expect(page.locator('.conduce-cierre__foto-falta')).toHaveCount(0);
  });

  test('Dashboard (admin): KPI «Conduces atascados» con el conteo del servidor y enlace a Administración', async ({ page }) => {
    await page.route('**/rest/v1/rpc/conduces_huerfanos*', (r) => r.fulfill({ json: [{ id: 'a' }, { id: 'b' }] }));
    await entrar(page);
    const kpi = page.locator('a.kpi-card', { hasText: 'Conduces atascados' });
    await expect(kpi).toBeVisible({ timeout: 20_000 });
    await expect(kpi).toHaveAttribute('href', '/admin/conduces-huerfanos');
    await expect(kpi.locator('.kpi-value')).toHaveText('2', { timeout: 10_000 });
  });

  test('Descarga REAL contra el Storage de dev: el visor de fotos baja el archivo sin abrir ventana', async ({ page }) => {
    await entrar(page);
    await page.goto(`${BASE}/inventario/salidas/${CONDUCE_CON_FOTO}/conduce`);
    const miniatura = page.locator('img[alt="Foto de la salida"]').first();
    await expect(miniatura).toBeVisible({ timeout: 20_000 });
    await miniatura.click();
    const paginasAntes = page.context().pages().length;
    const descarga = page.waitForEvent('download', { timeout: 20_000 });
    await page.locator('.lightbox__download').click();
    const d = await descarga;
    expect(d.suggestedFilename().length).toBeGreaterThan(0);
    expect(page.context().pages().length).toBe(paginasAntes);
    test.info().annotations.push({ type: 'archivo', description: d.suggestedFilename() });
  });

  test('Tema OSCURO real: cabecera animada con paleta oscura, sin scroll horizontal', async ({ page }) => {
    await entrar(page);
    // El tema es una preferencia del usuario (servidor): se cambia desde Configuración y se restaura al final.
    await page.goto(`${BASE}/configuracion`);
    await page.getByRole('button', { name: /Apariencia/i }).first().click().catch(() => undefined);
    const guardaTema = page.waitForResponse((r) => r.url().includes('set_mi_preferencia') || r.url().includes('usuario_preferencias'), { timeout: 10_000 }).catch(() => null);
    await page.locator('.cfg__seg-btn', { hasText: /^\s*Oscuro\s*$/ }).click();
    await guardaTema; // esperar a que el servidor guarde: recargar antes lo revertiría a la preferencia anterior
    try {
    await expect(page.locator('html')).toHaveAttribute('data-theme', 'dark');
    for (const ruta of ['/dashboard', '/flota/vehiculos', '/inventario/articulos']) {
      await page.goto(`${BASE}${ruta}`);
      await expect(page.locator('html'), `${ruta}: el tema oscuro debe persistir al recargar`).toHaveAttribute('data-theme', 'dark', { timeout: 15_000 });
      const anim = page.locator('app-saludo-animado, .cabecera-anim').first();
      await expect(anim).toBeVisible({ timeout: 20_000 });
      // La paleta oscura debe estar aplicada (se reintenta unos segundos: tras recargar, el primer fotograma puede ir con la clara).
      await expect.poll(() => anim.evaluate((el) => getComputedStyle(el).getPropertyValue('--sa-navy').trim().toLowerCase()), { message: `${ruta}: navy claro en oscuro`, timeout: 8_000 }).toBe('#dbe5f3');
      const sc = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(sc, `${ruta}: scroll horizontal`).toBeLessThanOrEqual(0);
    }
    await page.goto(`${BASE}/dashboard`);
    await page.screenshot({ path: 'qa/mock/capturas/ec2-dashboard-oscuro.png' });
    } finally {
      await page.goto(`${BASE}/configuracion`);
      await page.getByRole('button', { name: /Apariencia/i }).first().click().catch(() => undefined);
      const guardaClaro = page.waitForResponse((r) => r.url().includes('set_mi_preferencia') || r.url().includes('usuario_preferencias'), { timeout: 10_000 }).catch(() => null);
      await page.locator('.cfg__seg-btn', { hasText: /^\s*Claro\s*$/ }).click();
      await guardaClaro;
      await expect(page.locator('html')).toHaveAttribute('data-theme', 'light');
    }
  });

  test('DOS SESIONES del mismo usuario: lo que se oculta en una se ve oculto en la otra y vuelve al restaurar', async ({ browser }: { browser: Browser }) => {
    const ctxA = await browser.newContext();
    const ctxB = await browser.newContext();
    const a = await ctxA.newPage();
    const b = await ctxB.newPage();
    try {
      await entrar(a);
      await entrar(b);
      await restaurarSecciones(a);
      const titulo = 'Flujo de pedidos';
      await expect(a.locator('.tv__bloque', { hasText: titulo })).toBeVisible({ timeout: 20_000 });
      const guardado = a.waitForResponse((r) => r.url().includes('set_mi_preferencia'));
      await a.locator('.tv__bloque', { hasText: titulo }).locator('app-seccion-ocultar button').click();
      await guardado;
      await b.reload();
      await expect(b.locator('.tv__bloque', { hasText: titulo })).toHaveCount(0, { timeout: 20_000 });
      await expect(b.locator('.secciones-ocultas__boton', { hasText: titulo })).toBeVisible();
      const g2 = b.waitForResponse((r) => r.url().includes('set_mi_preferencia'));
      await b.locator('.secciones-ocultas__boton', { hasText: titulo }).click();
      await g2;
      await a.reload();
      await expect(a.locator('.tv__bloque', { hasText: titulo })).toBeVisible({ timeout: 20_000 });
    } finally {
      await ctxA.close();
      await ctxB.close();
    }
  });
});
