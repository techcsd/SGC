// Interruptor central A/B: lectura por dominio, falla cerrado hacia SGC y cambio vía RPC.
import { describe, it, expect, vi } from 'vitest';
import { signal } from '@angular/core';
import { FuenteDatosService } from './fuente-datos.service';

async function construir(resp: { data: unknown; error: { message: string } | null } | Error, rpcError: string | null = null) {
  const select = vi.fn(() => (resp instanceof Error ? Promise.reject(resp) : Promise.resolve(resp)));
  const rpc = vi.fn().mockResolvedValue({ error: rpcError ? { message: rpcError } : null });
  const svc = Object.create(FuenteDatosService.prototype) as FuenteDatosService;
  Object.assign(svc, {
    supabase: { client: { from: () => ({ select }), rpc } },
    _fuentes: signal({}),
    carga: null,
  });
  (svc as unknown as { fuentes: unknown }).fuentes = (svc as unknown as { _fuentes: { asReadonly(): unknown } })._fuentes.asReadonly();
  return { svc, select, rpc };
}

describe('FuenteDatosService', () => {
  it('sin cargar, todos los dominios están en SGC', async () => {
    const { svc } = await construir({ data: [], error: null });
    expect(svc.fuente('proveedores')).toBe('sgc');
  });

  it('lee la fuente de cada dominio una sola vez', async () => {
    const { svc, select } = await construir({ data: [{ dominio: 'proveedores', fuente: 'odoo' }, { dominio: 'ordenes_compra', fuente: 'sgc' }], error: null });
    await svc.cargar();
    await svc.cargar();
    expect(select).toHaveBeenCalledTimes(1);
    expect(svc.fuente('proveedores')).toBe('odoo');
    expect(svc.fuente('ordenes_compra')).toBe('sgc');
    expect(svc.fuente('solicitar_compra')).toBe('sgc');
  });

  it('si la lectura falla o devuelve basura, se queda en SGC', async () => {
    const a = await construir({ data: null, error: { message: 'boom' } });
    await a.svc.cargar();
    expect(a.svc.fuente('proveedores')).toBe('sgc');
    const b = await construir(new Error('red'));
    await b.svc.cargar();
    expect(b.svc.fuente('proveedores')).toBe('sgc');
    const c = await construir({ data: [{ dominio: 'proveedores', fuente: 'otra' }], error: null });
    await c.svc.cargar();
    expect(c.svc.fuente('proveedores')).toBe('sgc');
  });

  it('cambiar llama a la RPC y recarga; si el servidor rechaza, lanza', async () => {
    const ok = await construir({ data: [{ dominio: 'proveedores', fuente: 'odoo' }], error: null });
    await ok.svc.cambiar('proveedores', 'odoo');
    expect(ok.rpc).toHaveBeenCalledWith('odoo_fuente_dominio_set', { p_dominio: 'proveedores', p_fuente: 'odoo' });
    expect(ok.svc.fuente('proveedores')).toBe('odoo');
    const mal = await construir({ data: [], error: null }, 'No hay una instancia de Odoo habilitada');
    await expect(mal.svc.cambiar('proveedores', 'odoo')).rejects.toThrow('instancia de Odoo');
  });
});
