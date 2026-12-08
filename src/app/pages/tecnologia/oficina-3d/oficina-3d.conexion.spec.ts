import { describe, it, expect } from 'vitest';
import { estadoDeConexion } from './oficina-3d.service';

// EH5 — el chip nunca se pone rojo mientras todavía está conectando.
describe('estadoDeConexion', () => {
  it('conectando: sin canal y aún en el primer intento', () => expect(estadoDeConexion(false, true)).toBe('conectando'));
  it('en vivo: canal conectado (aunque sea el primer intento)', () => {
    expect(estadoDeConexion(true, true)).toBe('en_vivo');
    expect(estadoDeConexion(true, false)).toBe('en_vivo');
  });
  it('sondeo: sin canal después de intentar', () => expect(estadoDeConexion(false, false)).toBe('sondeo'));
});
