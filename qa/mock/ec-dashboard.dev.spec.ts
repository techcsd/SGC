// EC2/EC3/EC4/EC11 — Dashboard: ocultar/mostrar secciones (persistencia) y «Flota en vivo» con 1, 2 y 5 vehículos.
// Corre contra la app local apuntando a DEV (npm start -- --port 4300) con un usuario de dev:
//   QA_BASE_URL=http://localhost:4300 QA_DEV_EMAIL=… QA_DEV_PASSWORD=… npx playwright test -c playwright.mock.config.ts ec-dashboard
// Sin QA_DEV_PASSWORD se omite. Las capturas quedan en qa/mock/capturas/ (gitignoreado).
import { expect, test, type Page } from '@playwright/test';

const EMAIL = process.env['QA_DEV_EMAIL'] ?? 'tecnologia@constructorasd.com';
const PASSWORD = process.env['QA_DEV_PASSWORD'] ?? '';
const BASE = process.env['QA_BASE_URL'] ?? 'http://localhost:4300';

const KPIS = { requisiciones_hoy: 0, conduces_hoy: 0, entregas_hoy: 0, echadas_hoy: 0, vehiculos_en_uso: 0, usos_sin_cerrar: 0, bitacoras_hoy: 0 };
const FLUJO = { solicitada: 0, aprobada: 0, despachada: 0, en_ruta: 0, atrasados: 0, entregada: 0 };

function resumen(n: number, edadMin: number) {
  const base = [
    ['PP672600', 18.4861, -69.9312], ['Camión 2', 18.5601, -69.8002], ['Volteo 3', 18.4012, -70.0231],
    ['Grúa 4', 18.6, -69.95], ['Pickup 5', 18.45, -69.7],
  ] as const;
  return {
    kpis: KPIS, flujo: FLUJO, eventos: [], generado_en: new Date().toISOString(),
    flota: base.slice(0, n).map(([alias, lat, lng], i) => ({
      vehiculo_id: `v${i}`, placa: `PL${i}`, alias, chofer: 'Chofer', lat, lng, capturado_en: new Date().toISOString(), edad_min: edadMin,
      destino_lat: null, destino_lng: null, destino_texto: null, velocidad_estim_kmh: null,
    })),
  };
}

async function entrar(page: Page) {
  // el logo animado de arranque tapa los clics unos segundos: se apaga (preferencia del dispositivo) para la prueba
  await page.addInitScript(() => { try { localStorage.setItem('sgc_logo_al_refrescar', '0'); } catch { /* sin storage */ } });
  await page.goto(`${BASE}/auth`);
  await page.locator('#email').fill(EMAIL);
  await page.locator('#password').fill(PASSWORD);
  await page.locator('button[type="submit"]').click();
  await page.waitForURL('**/dashboard', { timeout: 40_000 });
  await despejar(page);
  await restaurarSecciones(page);
}

/** Una corrida abortada deja secciones ocultas en la preferencia del usuario de pruebas: se restauran antes de empezar. */
async function restaurarSecciones(page: Page) {
  const botones = page.locator('.secciones-ocultas__boton');
  for (let i = 0; i < 6 && (await botones.count()) > 0; i++) {
    const guardado = page.waitForResponse((r) => r.url().includes('set_mi_preferencia'), { timeout: 8_000 }).catch(() => null);
    await botones.first().click();
    await guardado;
  }
}

/** Cierra avisos que tapan la pantalla al entrar (novedades de versión, logo de arranque). */
async function despejar(page: Page) {
  for (let i = 0; i < 4; i++) {
    const velo = page.locator('.novedades__velo, .lr, .language-onboarding, app-language-onboarding [role="dialog"]').first();
    if (!(await velo.isVisible().catch(() => false))) { await page.waitForTimeout(600); if (!(await velo.isVisible().catch(() => false))) return; }
    await page.keyboard.press('Escape');
    await page.waitForTimeout(500);
  }
}

async function simular(page: Page, n: number, edadMin: number) {
  await page.route('**/rest/v1/rpc/tablero_vivo_resumen*', (r) => r.fulfill({ json: resumen(n, edadMin) }));
}

test.describe('Dashboard (EC)', () => {
  test.skip(!PASSWORD, 'sin QA_DEV_PASSWORD');
  test.setTimeout(120_000);

  test('ocultar y mostrar cada sección; persiste al recargar', async ({ page }) => {
    await simular(page, 2, 3);
    await entrar(page);
    const ids = [
      ['hoy_en_vivo', 'Hoy, en vivo'], ['flujo_pedidos', 'Flujo de pedidos'], ['flota_en_vivo', 'Flota en vivo'],
    ] as const;
    await expect(page.locator('.tv')).toBeVisible();
    // «Hoy, en vivo» completa
    // se espera la respuesta del servidor: recargar con la petición en vuelo la cancelaría (no es lo que se prueba)
    await Promise.all([
      page.waitForResponse((r) => r.url().includes('set_mi_preferencia') && r.ok()),
      page.locator('.tv__head app-seccion-ocultar button').click(),
    ]);
    await expect(page.locator('.tv')).toHaveCount(0);
    await expect(page.locator('.secciones-ocultas__boton')).toHaveCount(1);
    await page.reload();
    await despejar(page);
    await expect(page.locator('.secciones-ocultas__boton')).toHaveCount(1); // persiste (viene del servidor)
    await expect(page.locator('.tv')).toHaveCount(0);
    await page.locator('.secciones-ocultas__boton', { hasText: 'Hoy, en vivo' }).click();
    await expect(page.locator('.tv')).toBeVisible();
    // bloques internos
    for (const [, titulo] of ids.slice(1)) {
      await page.locator('.tv__bloque', { hasText: titulo }).locator('app-seccion-ocultar button').click();
      await expect(page.locator('.tv__bloque', { hasText: titulo })).toHaveCount(0);
      await page.locator('.secciones-ocultas__boton', { hasText: titulo }).click();
      await expect(page.locator('.tv__bloque', { hasText: titulo })).toBeVisible();
    }
    await page.screenshot({ path: 'qa/mock/capturas/dashboard-visible.png', fullPage: false });
    // limpiar el estado de prueba
    await expect(page.locator('.secciones-ocultas__boton')).toHaveCount(0);
  });

  for (const n of [1, 2, 5]) {
    test(`flota en vivo con ${n} vehículo(s): etiquetas dentro del lienzo`, async ({ page }) => {
      await simular(page, n, 3);
      await entrar(page);
      await expect(page.locator('.tv__bloque', { hasText: 'Flota en vivo' })).toBeVisible();
      // si no hay mapa real (sin key) se pinta la retícula SVG: todas las etiquetas deben caber en el viewBox
      const svg = page.locator('svg.tv__mapa');
      if (await svg.count()) {
        const caja = (await svg.boundingBox())!;
        const textos = svg.locator('text.tv__veh-label');
        for (let i = 0; i < (await textos.count()); i++) {
          const b = (await textos.nth(i).boundingBox())!;
          expect(b.x).toBeGreaterThanOrEqual(caja.x - 1);
          expect(b.x + b.width).toBeLessThanOrEqual(caja.x + caja.width + 1);
        }
      }
      await page.locator('.tv__bloque', { hasText: 'Flota en vivo' }).screenshot({ path: `qa/mock/capturas/flota-${n}.png` });
    });
  }

  for (const n of [1, 5]) {
    test(`sin Google Maps (bloqueado): retícula esquemática con ${n} vehículo(s), etiquetas dentro`, async ({ page }) => {
      await page.route('**/maps.googleapis.com/**', (r) => r.abort());
      await simular(page, n, 3);
      await entrar(page);
      const svg = page.locator('svg.tv__mapa');
      await expect(svg).toBeVisible({ timeout: 20_000 });
      const caja = (await svg.boundingBox())!;
      const textos = svg.locator('text.tv__veh-label');
      expect(await textos.count()).toBe(n);
      for (let i = 0; i < n; i++) {
        const b = (await textos.nth(i).boundingBox())!;
        expect(b.x).toBeGreaterThanOrEqual(caja.x - 1);
        expect(b.x + b.width).toBeLessThanOrEqual(caja.x + caja.width + 1);
      }
      await svg.screenshot({ path: `qa/mock/capturas/reticula-${n}.png` });
    });
  }

  test('todos sin señal: mensaje con minutos y hora', async ({ page }) => {
    await simular(page, 2, 74);
    await entrar(page);
    await expect(page.locator('.tv__aviso')).toContainText('74');
  });
});
