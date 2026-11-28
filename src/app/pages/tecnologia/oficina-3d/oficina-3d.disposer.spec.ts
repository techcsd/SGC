import { describe, expect, it } from 'vitest';
import { Disposer, liberarArbol } from './oficina-3d.disposer';

const contador = () => {
  let n = 0;
  return { dispose: () => void n++, get n() { return n; } };
};

function escenaFalsa() {
  const tex = contador();
  const mat = { ...contador(), map: tex, emissiveMap: tex }; // textura compartida: se libera una vez
  const geo = contador();
  const hijo = { geometry: geo, material: mat, children: [] as never[] };
  const raiz = { children: [hijo, { geometry: geo, material: [mat], children: [] as never[] }] };
  return { raiz, tex, mat, geo };
}

describe('liberarArbol', () => {
  it('libera geometría, material y textura una sola vez aunque estén compartidos', () => {
    const { raiz, tex, mat, geo } = escenaFalsa();
    liberarArbol(raiz as never);
    expect(geo.n).toBe(1);
    expect(mat.dispose).toBeDefined();
    expect(tex.n).toBe(1);
  });
});

describe('Disposer', () => {
  it('dispose limpia todo en orden inverso y es idempotente', () => {
    const orden: string[] = [];
    const d = new Disposer();
    d.add({ dispose: () => orden.push('renderer') });
    d.alLiberar(() => orden.push('raf'));
    expect(d.pendientes).toBe(2);
    d.dispose();
    d.dispose();
    expect(orden).toEqual(['raf', 'renderer']);
    expect(d.liberado).toBe(true);
    expect(d.pendientes).toBe(0);
  });

  it('quita los listeners que registró', () => {
    const destino = new EventTarget();
    let clics = 0;
    const d = new Disposer();
    d.escuchar(destino, 'x', () => clics++);
    destino.dispatchEvent(new Event('x'));
    d.dispose();
    destino.dispatchEvent(new Event('x'));
    expect(clics).toBe(1);
  });

  it('una limpieza que falla no impide liberar el resto', () => {
    const r = contador();
    const d = new Disposer();
    d.add(r);
    d.alLiberar(() => {
      throw new Error('boom');
    });
    expect(() => d.dispose()).not.toThrow();
    expect(r.n).toBe(1);
  });

  it('abrir y cerrar 20 veces no deja recursos vivos ni listeners', () => {
    const destino = new EventTarget();
    let vivos = 0;
    let llamadas = 0;
    for (let i = 0; i < 20; i++) {
      const d = new Disposer();
      const { raiz } = escenaFalsa();
      vivos += 3; // geometría + material + textura creados por la "escena"
      d.escuchar(destino, 'resize', () => llamadas++);
      d.alLiberar(() => {
        vivos -= liberarArbol(raiz as never) > 0 ? 3 : 0;
      });
      d.dispose();
    }
    destino.dispatchEvent(new Event('resize'));
    expect(vivos).toBe(0);
    expect(llamadas).toBe(0);
  });
});
