import { describe, it, expect } from 'vitest';
import { Injector, runInInjectionContext } from '@angular/core';
import { fuenteMatch } from './fuente-datos.guard';
import { Fuente, FuenteDatosService } from '../../../shared/services/fuente-datos.service';

function matchCon(fuenteActual: Fuente) {
  const injector = Injector.create({
    providers: [{ provide: FuenteDatosService, useValue: { cargar: () => Promise.resolve(), fuente: () => fuenteActual } }],
  });
  return (f: Fuente) => runInInjectionContext(injector, () => fuenteMatch('proveedores', f)({} as never, [] as never)) as Promise<boolean>;
}

describe('fuenteMatch', () => {
  it('con fuente = odoo solo coincide la ruta de Odoo', async () => {
    const m = matchCon('odoo');
    expect(await m('odoo')).toBe(true);
    expect(await m('sgc')).toBe(false);
  });
  it('con fuente = sgc solo coincide la ruta de SGC', async () => {
    const m = matchCon('sgc');
    expect(await m('sgc')).toBe(true);
    expect(await m('odoo')).toBe(false);
  });
});
