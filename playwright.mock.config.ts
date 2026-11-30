import { defineConfig, devices } from '@playwright/test';

// EC — pruebas de navegador SIN login contra un servidor simulado de Storage (qa/mock). Corren en Chromium y Firefox.
// Uso: npx playwright test -c playwright.mock.config.ts
export default defineConfig({
  testDir: './qa/mock',
  timeout: 30_000,
  workers: 1,
  reporter: [['list']],
  use: { headless: true },
  projects: [
    { name: 'chromium', use: { ...devices['Desktop Chrome'] } },
    { name: 'firefox', use: { ...devices['Desktop Firefox'] } },
  ],
});
