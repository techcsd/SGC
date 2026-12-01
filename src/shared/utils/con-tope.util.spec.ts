import { describe, it, expect, vi } from 'vitest';
import { conTope, TiempoAgotadoError } from './con-tope.util';

describe('conTope (ED8)', () => {
  it('resuelve si responde a tiempo', async () => {
    expect(await conTope(Promise.resolve(5), 50)).toBe(5);
  });
  it('rechaza con TiempoAgotadoError si no responde', async () => {
    vi.useFakeTimers();
    const p = conTope(new Promise<number>(() => {}), 12_000);
    const check = expect(p).rejects.toBeInstanceOf(TiempoAgotadoError);
    await vi.advanceTimersByTimeAsync(12_001);
    await check;
    vi.useRealTimers();
  });
  it('propaga el error original', async () => {
    await expect(conTope(Promise.reject(new Error('x')), 50)).rejects.toThrow('x');
  });
});
