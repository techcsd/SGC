import { describe, expect, it } from 'vitest';
import { parsearCarnetEscaneado } from './pase-lista-qr.util';

describe('parsearCarnetEscaneado (EI3)', () => {
  it('URL de producción', () => {
    expect(parsearCarnetEscaneado('https://sgcconstructorasd.com/verificar/CSD-000009')).toBe('CSD-000009');
  });
  it('URL de dev, con query y barra final', () => {
    expect(parsearCarnetEscaneado('https://dev.sgcconstructorasd.com/verificar/csd-000009/?x=1#a')).toBe('CSD-000009');
  });
  it('número suelto (lector USB) con espacios', () => {
    expect(parsearCarnetEscaneado('  CSD-000009\n')).toBe('CSD-000009');
  });
  it('basura → null', () => {
    expect(parsearCarnetEscaneado('')).toBeNull();
    expect(parsearCarnetEscaneado(null)).toBeNull();
    expect(parsearCarnetEscaneado('hola mundo')).toBeNull();
    expect(parsearCarnetEscaneado('https://x.com/')).toBeNull();
    expect(parsearCarnetEscaneado('a'.repeat(400))).toBeNull();
  });
});

describe('EJ5-H — carnets impresos desde la dirección vieja', () => {
  it('acepta la URL de sgc-ashen.vercel.app y el número suelto de la etiqueta', () => {
    expect(parsearCarnetEscaneado('https://sgc-ashen.vercel.app/verificar/CSD-000009')).toBe('CSD-000009');
    expect(parsearCarnetEscaneado('CSD-000009')).toBe('CSD-000009');
    expect(parsearCarnetEscaneado('https://dev.sgcconstructorasd.com/verificar/CSD-000009')).toBe('CSD-000009');
  });
});
