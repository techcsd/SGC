import { describe, it, expect } from 'vitest';
import { esPosibleDuplicado, ordenarConExistenciaPrimero } from './articulo-duplicado.util';

describe('articulo-duplicado.util', () => {
  it('detecta «(copia)»', () => {
    expect(esPosibleDuplicado('PATAS AJUSTABLES CSD (copia)')).toBe(true);
    expect(esPosibleDuplicado('PATAS AJUSTABLES CSD')).toBe(false);
    expect(esPosibleDuplicado(null)).toBe(false);
  });
  it('baja los de 0 y sin dato; los de más existencia primero', () => {
    const r = ordenarConExistenciaPrimero([
      { id: 'a', disponible: 0 }, { id: 'b', disponible: 5 }, { id: 'c', disponible: null }, { id: 'd', disponible: 66 },
    ]);
    expect(r.map((x) => x.id)).toEqual(['d', 'b', 'a', 'c']);
  });
});
