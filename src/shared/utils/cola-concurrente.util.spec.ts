import { describe, it, expect } from 'vitest';
import { conConcurrencia } from './cola-concurrente.util';

describe('conConcurrencia', () => {
  it('nunca pasa del límite y procesa todos en orden de arranque', async () => {
    let activos = 0;
    let maximo = 0;
    const orden: number[] = [];
    await conConcurrencia([0, 1, 2, 3, 4, 5, 6, 7, 8, 9], 3, async (n) => {
      orden.push(n);
      activos++;
      maximo = Math.max(maximo, activos);
      await new Promise((r) => setTimeout(r, 2));
      activos--;
    });
    expect(maximo).toBeLessThanOrEqual(3);
    expect(orden).toEqual([0, 1, 2, 3, 4, 5, 6, 7, 8, 9]);
  });

  it('un fallo no frena a los demás', async () => {
    const hechos: number[] = [];
    await conConcurrencia([1, 2, 3], 2, async (n) => {
      if (n === 2) throw new Error('x');
      hechos.push(n);
    });
    expect(hechos.sort()).toEqual([1, 3]);
  });

  it('lista vacía no falla', async () => {
    await expect(conConcurrencia([], 4, async () => undefined)).resolves.toBeUndefined();
  });
});
