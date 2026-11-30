// Agente — "TypeError: NetworkError when attempting to fetch resource." (Firefox)
// llegaba al panel de errores como bug de la app cuando solo era un corte de red.
import { TestBed } from '@angular/core/testing';
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { AppErrorHandler } from './error-handler';
import { SupabaseService } from './services/supabase.service';

describe('AppErrorHandler — fallos de red', () => {
  let rpc: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    rpc = vi.fn(async () => ({ data: null, error: null }));
    const fake = {
      client: {
        rpc,
        auth: { getSession: async () => ({ data: { session: { user: { id: 'u' } } } }) },
      },
    } as unknown as SupabaseService;
    TestBed.configureTestingModule({
      providers: [AppErrorHandler, { provide: SupabaseService, useValue: fake }],
    });
    vi.spyOn(console, 'error').mockImplementation(() => undefined);
    vi.spyOn(console, 'warn').mockImplementation(() => undefined);
  });

  afterEach(() => {
    vi.restoreAllMocks();
    sessionStorage.removeItem('sgc:chunk-reload-at');
    window.dispatchEvent(new Event('pageshow'));
  });

  const flush = () => new Promise((r) => setTimeout(r, 0));

  it('no reporta un NetworkError de fetch sin conexión', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    TestBed.inject(AppErrorHandler).handleError(new TypeError('NetworkError when attempting to fetch resource.'));
    await flush();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('no reporta el NetworkError de un fetch abortado al salir/recargar la página', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    const handler = TestBed.inject(AppErrorHandler);
    window.dispatchEvent(new Event('pagehide'));
    handler.handleError(new TypeError('NetworkError when attempting to fetch resource.'));
    await flush();
    expect(rpc).not.toHaveBeenCalled();
  });

  it('con conexión, el fallo de red se reporta marcado como tipo red', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(true);
    TestBed.inject(AppErrorHandler).handleError(new TypeError('Failed to fetch'));
    await flush();
    expect(rpc).toHaveBeenCalledTimes(1);
    const args = rpc.mock.calls[0][1] as { p_context: { tipo?: string; online?: boolean } };
    expect(args.p_context.tipo).toBe('red');
    expect(args.p_context.online).toBe(true);
  });

  it('un TypeError cualquiera sí se reporta', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    TestBed.inject(AppErrorHandler).handleError(new TypeError("Cannot read properties of undefined (reading 'x')"));
    await flush();
    expect(rpc).toHaveBeenCalledTimes(1);
  });

  it('"Failed to fetch dynamically imported module" sigue yendo por chunk-reload', async () => {
    // Marca anti-bucle reciente: reloadForNewVersion no llega a location.reload en el test.
    sessionStorage.setItem('sgc:chunk-reload-at', String(Date.now()));
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    TestBed.inject(AppErrorHandler).handleError(new TypeError('Failed to fetch dynamically imported module: x.js'));
    await flush();
    expect(String(warn.mock.calls[0]?.[0])).toContain('Módulo desactualizado');
    expect(rpc).not.toHaveBeenCalled();
  });
});
