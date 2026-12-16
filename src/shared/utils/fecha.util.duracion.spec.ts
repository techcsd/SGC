import { formatearDuracion } from './fecha.util';

describe('formatearDuracion (EJ1)', () => {
  it('menos de una hora → minutos', () => expect(formatearDuracion(45)).toBe('45 min'));
  it('333 min → 5 h 33 min (el caso del tablero)', () => expect(formatearDuracion(333)).toBe('5 h 33 min'));
  it('hora exacta → sin minutos', () => expect(formatearDuracion(120)).toBe('2 h'));
  it('1600 min → 1 d 2 h', () => expect(formatearDuracion(1600)).toBe('1 d 2 h'));
  it('día exacto → solo días', () => expect(formatearDuracion(1440)).toBe('1 d'));
  it('2 d 3 h', () => expect(formatearDuracion(2 * 1440 + 3 * 60 + 20)).toBe('2 d 3 h'));
  it('null/negativo → guion', () => {
    expect(formatearDuracion(null)).toBe('—');
    expect(formatearDuracion(-5)).toBe('—');
  });
});
