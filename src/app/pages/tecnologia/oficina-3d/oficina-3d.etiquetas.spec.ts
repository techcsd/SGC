import { describe, it, expect } from 'vitest';
import { desplazarEtiquetas } from './oficina-3d.etiquetas';

describe('desplazarEtiquetas', () => {
  it('baja la etiqueta que se encima con otra (caso Ingeniero / Guardián G1)', () => {
    const r = desplazarEtiquetas([
      { id: 'ing', x: 100, y: 100, w: 80, h: 20 },
      { id: 'g1', x: 120, y: 104, w: 90, h: 20 },
    ]);
    expect(r.get('ing')).toBe(0);
    expect(r.get('g1')).toBe(20 + 4 - 4); // y final = 100+20+4 = 124; original 104 → +20
  });

  it('no mueve etiquetas que no se tocan', () => {
    const r = desplazarEtiquetas([
      { id: 'a', x: 0, y: 0, w: 50, h: 20 },
      { id: 'b', x: 200, y: 0, w: 50, h: 20 },
      { id: 'c', x: 0, y: 100, w: 50, h: 20 },
    ]);
    expect([...r.values()]).toEqual([0, 0, 0]);
  });

  it('resuelve tres encimadas en cascada', () => {
    const r = desplazarEtiquetas([
      { id: 'a', x: 0, y: 0, w: 60, h: 20 },
      { id: 'b', x: 10, y: 5, w: 60, h: 20 },
      { id: 'c', x: 20, y: 8, w: 60, h: 20 },
    ]);
    const ys = [0 + (r.get('a') ?? 0), 5 + (r.get('b') ?? 0), 8 + (r.get('c') ?? 0)];
    expect(ys[1]).toBeGreaterThanOrEqual(ys[0] + 20);
    expect(ys[2]).toBeGreaterThanOrEqual(ys[1] + 20);
  });
});
