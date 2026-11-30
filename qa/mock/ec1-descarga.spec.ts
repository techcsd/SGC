// EC1 — «Descargar» de una foto de Storage debe GUARDAR el archivo (evento `download`) y NO abrir otra ventana.
// Servidor simulado de Storage (mismo contrato que Supabase: con `?download=` responde Content-Disposition: attachment).
// El origen de la página y el del «Storage» son distintos (como en producción: dominio de la app vs *.supabase.co).
import { expect, test } from '@playwright/test';
import { build } from 'esbuild';
import * as http from 'node:http';
import type { AddressInfo } from 'node:net';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
let storage: http.Server; let app: http.Server; let urlStorage = ''; let urlApp = ''; let bundle = '';
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': '*', 'access-control-expose-headers': '*' };

test.beforeAll(async () => {
  const r = await build({ entryPoints: ['src/shared/utils/descargar-archivo.util.ts'], bundle: true, format: 'iife', globalName: 'U', write: false });
  bundle = r.outputFiles[0].text;
  storage = http.createServer((req, res) => {
    const u = new URL(req.url ?? '/', 'http://x');
    if (req.method === 'OPTIONS') { res.writeHead(204, cors); res.end(); return; }
    if (u.searchParams.get('token') === 'vencido') { res.writeHead(400, { ...cors, 'content-type': 'application/json' }); res.end('{"error":"InvalidJWT"}'); return; }
    const dl = u.searchParams.get('download');
    res.writeHead(200, { ...cors, 'content-type': 'image/png', ...(dl ? { 'content-disposition': `attachment; filename="${dl}"` } : {}) });
    res.end(req.method === 'HEAD' ? undefined : PNG);
  });
  await new Promise<void>((ok) => storage.listen(0, '127.0.0.1', ok));
  urlStorage = `http://127.0.0.1:${(storage.address() as AddressInfo).port}`;
  app = http.createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(`<!doctype html><button id="b">Descargar</button><script>${bundle}</script>`);
  });
  await new Promise<void>((ok) => app.listen(0, '127.0.0.1', ok));
  urlApp = `http://127.0.0.1:${(app.address() as AddressInfo).port}`;
});
test.afterAll(() => { storage.close(); app.close(); });

const firmada = (token = 'ok') => `${urlStorage}/storage/v1/object/sign/vehiculos/PP672600/foto.png?token=${token}`;

test('descargar: dispara un download con el nombre pedido y no abre ventanas', async ({ page, context }) => {
  const paginasNuevas: string[] = [];
  context.on('page', (p) => paginasNuevas.push(p.url()));
  await page.goto(urlApp);
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.evaluate((u) => (window as unknown as { U: { descargarUrl(u: string, n: string): Promise<boolean> } }).U.descargarUrl(u, 'PP672600-foto-1'), firmada()),
  ]);
  expect(dl.suggestedFilename()).toBe('PP672600-foto-1.png');
  expect(paginasNuevas).toEqual([]);
  expect(page.url()).toBe(`${urlApp}/`); // la pantalla no se movió
});

test('descargar: funciona aunque fetch esté bloqueado (sin CORS)', async ({ page, context }) => {
  const paginasNuevas: string[] = [];
  context.on('page', (p) => paginasNuevas.push(p.url()));
  await page.goto(urlApp);
  await page.evaluate(() => { window.fetch = () => Promise.reject(new TypeError('CORS')); });
  const [dl] = await Promise.all([
    page.waitForEvent('download', { timeout: 10_000 }),
    page.evaluate((u) => (window as unknown as { U: { descargarUrl(u: string, n: string): Promise<boolean> } }).U.descargarUrl(u, 'foto'), firmada()),
  ]);
  expect(dl.suggestedFilename()).toBe('foto.png');
  expect(paginasNuevas).toEqual([]);
});

test('firma vencida: devuelve false, no descarga y no abre ventanas', async ({ page, context }) => {
  const paginasNuevas: string[] = [];
  context.on('page', (p) => paginasNuevas.push(p.url()));
  await page.goto(urlApp);
  let descargo = false;
  page.on('download', () => { descargo = true; });
  const ok = await page.evaluate((u) => (window as unknown as { U: { descargarUrl(u: string, n: string): Promise<boolean> } }).U.descargarUrl(u, 'foto'), firmada('vencido'));
  await page.waitForTimeout(800);
  expect(ok).toBe(false);
  expect(descargo).toBe(false);
  expect(paginasNuevas).toEqual([]);
});
