import { describe, it, expect, vi } from 'vitest';
import { firstValueFrom, of } from 'rxjs';
import { PreloadPorPermiso, moduloDeRuta } from './preload-por-permiso';
import { Route } from '@angular/router';

function estrategia(modulos: string[]): PreloadPorPermiso {
  const e = Object.create(PreloadPorPermiso.prototype) as PreloadPorPermiso;
  Object.assign(e, { user: { hasModulo: (m: string) => modulos.includes(m) } });
  return e;
}

describe('PreloadPorPermiso', () => {
  it('mapea la ruta al módulo de permisos', () => {
    expect(moduloDeRuta('inventario')).toBe('inventario');
    expect(moduloDeRuta('tecnologia/algo')).toBe('tecnologia');
    expect(moduloDeRuta('mensajes')).toBeNull();
  });

  it('no precarga módulos sin permiso ni rutas sin loadChildren', async () => {
    const load = vi.fn().mockReturnValue(of('cargado'));
    const e = estrategia(['inventario']);
    const sinPermiso: Route = { path: 'flota', loadChildren: () => Promise.resolve([]) };
    expect(await firstValueFrom(e.preload(sinPermiso, load))).toBeNull();
    const sinHijos: Route = { path: 'inventario', loadComponent: () => Promise.resolve(class {}) };
    expect(await firstValueFrom(e.preload(sinHijos, load))).toBeNull();
    const nunca: Route = { path: 'practica', loadChildren: () => Promise.resolve([]) };
    expect(await firstValueFrom(e.preload(nunca, load))).toBeNull();
    expect(load).not.toHaveBeenCalled();
  });

  it('precarga el módulo permitido en reposo', async () => {
    const load = vi.fn().mockReturnValue(of('cargado'));
    const e = estrategia(['inventario']);
    const ok: Route = { path: 'inventario', loadChildren: () => Promise.resolve([]) };
    expect(await firstValueFrom(e.preload(ok, load))).toBe('cargado');
    expect(load).toHaveBeenCalledOnce();
  });
});
