import { describe, it, expect } from 'vitest';
import { rutaDeNotificacion } from './notificaciones-centro.service';

describe('rutaDeNotificacion (EM17)', () => {
  it('agrega el elemento cuando la ruta es solo el módulo', () => {
    expect(rutaDeNotificacion({ ruta: '/inventario/requisiciones', referencia_id: 'abc', referencia_tipo: 'requisicion' }))
      .toBe('/inventario/requisiciones?req=abc');
  });
  it('respeta una ruta que ya trae query', () => {
    expect(rutaDeNotificacion({ ruta: '/flota/combustible-log?echada=1', referencia_id: 'abc', referencia_tipo: 'echada' }))
      .toBe('/flota/combustible-log?echada=1');
  });
  it('sin referencia conocida deja la ruta como viene', () => {
    expect(rutaDeNotificacion({ ruta: '/proyectos/personal', referencia_id: null, referencia_tipo: null })).toBe('/proyectos/personal');
    expect(rutaDeNotificacion({ ruta: '/x', referencia_id: 'a', referencia_tipo: 'desconocido' })).toBe('/x');
    expect(rutaDeNotificacion({ ruta: null, referencia_id: 'a', referencia_tipo: 'echada' })).toBeNull();
  });
});
